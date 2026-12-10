#include "filecache.hpp"

#include <utility>

#include <spdlog/spdlog.h>

#include "abaddon.hpp"
#include "MurmurHash3.h"

std::string GetCachedName(const std::string &str) {
    uint32_t out;
    MurmurHash3_x86_32(str.c_str(), static_cast<int>(str.size()), 0, &out);
    return std::to_string(out);
}

Cache::Cache() {
    gchar *rand = g_uuid_string_random();
    std::string randstr = rand;
    g_free(rand);
    m_tmp_path = std::filesystem::temp_directory_path() / ("abaddon-cache-" + randstr);
    std::filesystem::create_directories(m_tmp_path);
    m_worker.set_file_path(m_tmp_path);
}

Cache::~Cache() {
    m_worker.stop();

    for (auto &future : m_futures) {
        if (future.valid()) {
            try { // dont care about stored exceptions
                future.get();
            } catch (...) {}
        }
    }

    std::error_code err;
    if (!std::filesystem::remove_all(m_tmp_path, err))
        fprintf(stderr, "error removing tmp dir\n");
}

Cache::ClearResult Cache::ClearCache() {
    Cache::ClearResult result;

    // The root can be gone while the client is running: Windows Disk Cleanup
    // sweeps %TEMP%, a cleaner does the same, or someone removes the folder by
    // hand. directory_iterator throws on a missing root, and this runs from a GTK
    // signal handler, so the exception would have nowhere to land. Recreated
    // instead, which also means the cache keeps working afterwards instead of
    // failing every download for the rest of the session.
    std::error_code ec;
    std::filesystem::create_directories(m_tmp_path, ec);

    std::filesystem::directory_iterator it(m_tmp_path, ec);
    if (ec) {
        spdlog::get("ui")->warn("could not read the file cache at {}: {}", m_tmp_path.string(), ec.message());
        return result;
    }

    for (const auto &entry : it) {
        std::error_code size_ec;
        const auto size = std::filesystem::is_regular_file(entry.path(), size_ec) && !size_ec
                              ? std::filesystem::file_size(entry.path(), size_ec)
                              : 0;

        std::error_code rm_ec;
        // A file the worker is still writing is held open, and Windows will not
        // delete it. Counted, not fatal: the next clear takes it.
        const auto n = std::filesystem::remove_all(entry.path(), rm_ec);
        if (rm_ec || n == 0) {
            ++result.Failed;
        } else {
            ++result.Removed;
            if (!size_ec) result.Bytes += size;
        }
    }

    return result;
}
std::filesystem::path Cache::GetCachePath() const {
    return m_tmp_path;
}

void Cache::RespondFromPath(const std::filesystem::path &path, const callback_type &cb) {
    cb(path.string());
}

void Cache::GetFileFromURL(const std::string &url, const callback_type &cb) {
    auto cache_path = m_tmp_path / GetCachedName(url);
    if (std::filesystem::exists(cache_path)) {
        m_mutex.lock();
        m_futures.push_back(std::async(std::launch::async, [cache_path, cb]() { RespondFromPath(cache_path, cb); }));
        m_mutex.unlock();
        return;
    }

    if (m_callbacks.find(url) != m_callbacks.end()) {
        m_callbacks[url].push_back(cb);
    } else {
        m_callbacks[url].push_back(cb);
        m_worker.add_image(url, [this, url](const std::string &path) {
            OnFetchComplete(url);
        });
    }
}

std::string Cache::GetPathIfCached(const std::string &url) {
    auto cache_path = m_tmp_path / GetCachedName(url);
    if (std::filesystem::exists(cache_path)) {
        return cache_path.string();
    }

    return "";
}

// this just seems really yucky
void Cache::CleanupFutures() {
    std::lock_guard<std::mutex> l(m_mutex);
    for (auto it = m_futures.begin(); it != m_futures.end();) {
        if (it->valid() && it->wait_for(std::chrono::seconds(0)) == std::future_status::ready)
            it = m_futures.erase(it);
        else
            it++;
    }
}

void Cache::OnResponse(const std::string &url) {
    CleanupFutures(); // see above comment

    auto path = m_tmp_path / GetCachedName(url);

    m_mutex.lock();
    const auto key = static_cast<std::string>(url);
    auto callbacks = std::move(m_callbacks[key]);
    m_callbacks.erase(key);
    m_mutex.unlock();
    for (const auto &cb : callbacks)
        cb(path.string());
}

void Cache::OnFetchComplete(const std::string &url) {
    m_mutex.lock();
    m_futures.push_back(std::async(std::launch::async, [this, url] { OnResponse(url); }));
    m_mutex.unlock();
}

FileCacheWorkerThread::FileCacheWorkerThread() {
    m_multi_handle = curl_multi_init();
    m_thread = std::thread([this] { loop(); });
}

FileCacheWorkerThread::~FileCacheWorkerThread() {
    if (!m_stop) stop();
    for (const auto handle : m_handles)
        curl_easy_cleanup(handle);
    curl_multi_cleanup(m_multi_handle);
}

void FileCacheWorkerThread::set_file_path(const std::filesystem::path &path) {
    m_data_path = path;
}

void FileCacheWorkerThread::add_image(const std::string &string, callback_type callback) {
    m_queue_mutex.lock();
    m_queue.push({ string, std::move(callback) });
    m_cv.notify_one();
    m_queue_mutex.unlock();
}

void FileCacheWorkerThread::stop() {
    m_stop = true;
    if (m_thread.joinable()) {
        m_cv.notify_all();
        m_thread.join();
    }
}

void FileCacheWorkerThread::loop() {
    timeval timeout {};
    timeout.tv_sec = 1;
    timeout.tv_usec = 0;

    while (!m_stop) {
        if (m_handles.empty()) {
            std::unique_lock<std::mutex> lock(m_queue_mutex);
            if (m_queue.empty())
                m_cv.wait(lock);
        }

        static const auto concurrency = static_cast<size_t>(Abaddon::Get().GetSettings().CacheHTTPConcurrency);
        if (m_handles.size() < concurrency) {
            std::optional<QueueEntry> entry;
            m_queue_mutex.lock();
            if (!m_queue.empty()) {
                entry = std::move(m_queue.front());
                m_queue.pop();
            }
            m_queue_mutex.unlock();

            if (entry.has_value()) {
                if (m_callbacks.find(entry->URL) != m_callbacks.end()) {
                    printf("url is being requested twice :(\n");
                    continue;
                }

                // add the ! and rename after so the image loader thing doesnt pick it up if its not done yet
                auto path = m_data_path / (GetCachedName(entry->URL) + "!");
                FILE *fp = std::fopen(path.string().c_str(), "wb");
                if (fp == nullptr) {
                    printf("couldn't open fp\n");
                    continue;
                }

                CURL *handle = curl_easy_init();
                m_handles.insert(handle);
                curl_easy_setopt(handle, CURLOPT_URL, entry->URL.c_str());
                curl_easy_setopt(handle, CURLOPT_FOLLOWLOCATION, 1L);
                // These handles are built here rather than by http::request, so
                // they need the same CA bundle by hand. Without it the handshake
                // fails against the prefix libcurl was compiled for, which does
                // not exist on a copied install, and every avatar lands as an
                // empty file.
                if (const auto &ca = http::CABundlePath(); !ca.empty()) {
                    curl_easy_setopt(handle, CURLOPT_CAINFO, ca.c_str());
                }
                // Named explicitly: relying on the implicit default means a
                // handle that ever stops being a plain fopen target silently
                // writes nothing.
                curl_easy_setopt(handle, CURLOPT_WRITEFUNCTION, fwrite);
                curl_easy_setopt(handle, CURLOPT_WRITEDATA, fp);
                // Bounded so one stalled CDN connection cannot hold a slot in
                // the concurrency window for the life of the process.
                curl_easy_setopt(handle, CURLOPT_CONNECTTIMEOUT, 15L);
                curl_easy_setopt(handle, CURLOPT_TIMEOUT, 30L);
                curl_easy_setopt(handle, CURLOPT_NOSIGNAL, 1L);

                m_handle_urls[handle] = entry->URL;
                m_curl_file_handles[handle] = fp;
                m_callbacks[entry->URL] = entry->Callback;
                m_paths[entry->URL] = std::move(path);

                curl_multi_add_handle(m_multi_handle, handle);
            }
        }

        fd_set fdread;
        fd_set fdwrite;
        fd_set fdexcep;
        int maxfd = -1;
        FD_ZERO(&fdread);
        FD_ZERO(&fdwrite);
        FD_ZERO(&fdexcep);
        curl_multi_fdset(m_multi_handle, &fdread, &fdwrite, &fdexcep, &maxfd);
        if (maxfd == -1) {
            std::this_thread::sleep_for(std::chrono::milliseconds(100));
        } else {
            select(maxfd + 1, &fdread, &fdwrite, &fdexcep, &timeout);
        }

        curl_multi_perform(m_multi_handle, &m_running_handles);

        int num_msgs;
        while (auto *msg = curl_multi_info_read(m_multi_handle, &num_msgs)) {
            if (msg->msg != CURLMSG_DONE) continue;

            // Copied before cleanup: msg->easy_handle points at memory curl owns
            // and frees, so reading it after curl_easy_cleanup is reading freed
            // memory.
            CURL *handle = msg->easy_handle;
            const CURLcode result = msg->data.result;

            const auto url = m_handle_urls.at(handle);
            if (const auto fp = m_curl_file_handles.find(handle); fp != m_curl_file_handles.end()) {
                std::fclose(fp->second);
                m_curl_file_handles.erase(fp);
            }

            m_handles.erase(handle);
            m_handle_urls.erase(handle);
            curl_multi_remove_handle(m_multi_handle, handle);
            curl_easy_cleanup(handle);

            auto pending = m_paths.at(url).string();
            auto cb = m_callbacks.at(url);
            m_callbacks.erase(url);
            m_paths.erase(url);

            // A failed transfer leaves an empty or partial file behind. Renaming
            // it into place would make the image loader treat it as a cache hit
            // for the rest of the session, so the failure is logged and the
            // leftover removed instead.
            if (result != CURLE_OK) {
                if (auto logger = spdlog::get("ui")) {
                    logger->warn("image download failed ({}): {}", curl_easy_strerror(result), url);
                }
                std::error_code remove_ec;
                std::filesystem::remove(pending, remove_ec);
                continue;
            }

            // chop off the !
            auto final_path = pending;
            final_path.pop_back();

            std::error_code rename_ec;
            std::filesystem::rename(pending, final_path, rename_ec);
            if (rename_ec) {
                if (auto logger = spdlog::get("ui")) {
                    logger->warn("could not finish cached image {}: {}", url, rename_ec.message());
                }
                std::error_code remove_ec;
                std::filesystem::remove(pending, remove_ec);
                continue;
            }

            cb(final_path);
        }
    }
}
