#ifdef WITH_VOICE
#include "recorder.hpp"

#include <cmath>
#include <cstdio>
#include <cstring>
#include <ctime>
#include <system_error>

#include <spdlog/spdlog.h>

namespace {

void PutU16(unsigned char *out, uint16_t value) {
    out[0] = static_cast<unsigned char>(value & 0xFF);
    out[1] = static_cast<unsigned char>((value >> 8) & 0xFF);
}

void PutU32(unsigned char *out, uint32_t value) {
    out[0] = static_cast<unsigned char>(value & 0xFF);
    out[1] = static_cast<unsigned char>((value >> 8) & 0xFF);
    out[2] = static_cast<unsigned char>((value >> 16) & 0xFF);
    out[3] = static_cast<unsigned char>((value >> 24) & 0xFF);
}

// Canonical 44-byte PCM header. Written twice: once with a zero length to
// reserve the space, once with the real length when the call ends, because the
// length is not known until then.
void BuildWavHeader(unsigned char *header, uint32_t data_bytes) {
    constexpr uint16_t channels = VoiceRecorder::Channels;
    constexpr uint32_t sample_rate = VoiceRecorder::SampleRate;
    constexpr uint16_t bits = VoiceRecorder::Bits;
    constexpr uint16_t block_align = channels * (bits / 8);
    constexpr uint32_t byte_rate = sample_rate * block_align;

    std::memcpy(header + 0, "RIFF", 4);
    PutU32(header + 4, 36 + data_bytes);
    std::memcpy(header + 8, "WAVE", 4);
    std::memcpy(header + 12, "fmt ", 4);
    PutU32(header + 16, 16);
    PutU16(header + 20, 1); // PCM, uncompressed
    PutU16(header + 22, channels);
    PutU32(header + 24, sample_rate);
    PutU32(header + 28, byte_rate);
    PutU16(header + 32, block_align);
    PutU16(header + 34, bits);
    std::memcpy(header + 36, "data", 4);
    PutU32(header + 40, data_bytes);
}

// A channel or guild id is a fine label; a path is not. Everything outside
// [A-Za-z0-9_-] collapses to '-'.
std::string SanitiseLabel(const std::string &label) {
    if (label.empty()) return "call";

    std::string out;
    out.reserve(label.size());
    for (const char c : label) {
        const bool alnum = (c >= '0' && c <= '9') || (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z');
        out.push_back(alnum || c == '-' || c == '_' ? c : '-');
    }
    return out;
}

std::string Timestamp() {
    const std::time_t now = std::time(nullptr);
    std::tm local {};
#ifdef _WIN32
    localtime_s(&local, &now);
#else
    localtime_r(&now, &local);
#endif
    char buf[32] = {};
    std::strftime(buf, sizeof(buf), "%Y%m%d-%H%M%S", &local);
    return buf;
}

// Two calls inside the same second must not truncate each other, so an
// existing name bumps the suffix instead of being reopened.
std::filesystem::path PickPath(const std::filesystem::path &dir, const std::string &label) {
    const std::string base = "abaddon-" + SanitiseLabel(label) + "-" + Timestamp();
    std::error_code ec;

    for (int attempt = 0; attempt < 100; attempt++) {
        const std::string name = attempt == 0
            ? base + ".wav"
            : base + "-" + std::to_string(attempt) + ".wav";
        const auto candidate = dir / name;
        if (!std::filesystem::exists(candidate, ec)) return candidate;
    }

    return dir / (base + "-" + std::to_string(static_cast<unsigned long long>(std::time(nullptr))) + ".wav");
}

void LogInfo(const std::string &message) {
    if (auto log = spdlog::get("audio"); log) log->info("{}", message);
}

void LogError(const std::string &message) {
    if (auto log = spdlog::get("audio"); log) log->error("{}", message);
}

} // namespace

VoiceRecorder::~VoiceRecorder() {
    Stop();
}

bool VoiceRecorder::Start(const std::filesystem::path &directory, const std::string &label) {
    if (m_active.load(std::memory_order_acquire)) Stop();

    std::error_code ec;
    std::filesystem::create_directories(directory, ec);
    if (!std::filesystem::is_directory(directory, ec)) {
        LogError("recording: cannot use " + directory.string());
        return false;
    }

    const auto path = PickPath(directory, label);
    m_file.open(path, std::ios::binary | std::ios::trunc);
    if (!m_file.is_open()) {
        LogError("recording: cannot open " + path.string());
        return false;
    }

    unsigned char header[HeaderBytes] = {};
    BuildWavHeader(header, 0);
    m_file.write(reinterpret_cast<const char *>(header), HeaderBytes);
    m_file.flush();
    if (!m_file.good()) {
        LogError("recording: cannot reserve the header of " + path.string());
        m_file.close();
        return false;
    }

    m_path = path.string();
    m_data_bytes = 0;
    m_dropped.store(0, std::memory_order_relaxed);
    m_full.store(false, std::memory_order_relaxed);
    m_stop.store(false, std::memory_order_relaxed);
    m_head.store(0, std::memory_order_relaxed);
    m_tail.store(0, std::memory_order_relaxed);

    if (m_ring.size() != RingFrames * Channels) {
        m_ring.assign(RingFrames * Channels, 0);
    }

    m_writer = std::thread(&VoiceRecorder::WriteLoop, this);
    m_active.store(true, std::memory_order_release);

    LogInfo("recording to " + m_path);
    return true;
}

void VoiceRecorder::Push(const float *frames, size_t frame_count) noexcept {
    if (!m_active.load(std::memory_order_relaxed) || frames == nullptr || frame_count == 0) return;

    if (m_full.load(std::memory_order_relaxed)) {
        m_dropped.fetch_add(frame_count, std::memory_order_relaxed);
        return;
    }

    const uint64_t head = m_head.load(std::memory_order_relaxed);
    const uint64_t tail = m_tail.load(std::memory_order_acquire);
    const size_t used = static_cast<size_t>(head - tail);

    size_t take = frame_count;
    if (used >= RingFrames) {
        take = 0;
    } else if (take > RingFrames - used) {
        take = RingFrames - used;
    }

    if (take > 0) {
        int16_t *ring = m_ring.data();
        for (size_t i = 0; i < take; i++) {
            const size_t slot = static_cast<size_t>((head + i) & RingMask) * Channels;

            float left = frames[i * 2];
            float right = frames[i * 2 + 1];
            left = left > 1.0f ? 1.0f : (left < -1.0f ? -1.0f : left);
            right = right > 1.0f ? 1.0f : (right < -1.0f ? -1.0f : right);

            ring[slot + 0] = static_cast<int16_t>(std::lrintf(left * 32767.0f));
            ring[slot + 1] = static_cast<int16_t>(std::lrintf(right * 32767.0f));
        }

        m_head.store(head + take, std::memory_order_release);
    }

    if (take < frame_count) {
        m_dropped.fetch_add(frame_count - take, std::memory_order_relaxed);
    }

    // This is the one lock-free notify in the class, so a wakeup can in theory
    // land in the window between the writer's predicate check and its block and
    // be lost. Nothing hangs on it: the next callback notifies again ~10 ms
    // later, and Stop() notifies with the mutex held, which is the case that
    // actually has to be exact.
    m_wake.notify_one();
}

void VoiceRecorder::WriteLoop() {
    std::vector<int16_t> chunk(IoChunkFrames * Channels, 0);
    std::unique_lock<std::mutex> lock(m_wake_mutex);

    while (true) {
        m_wake.wait(lock, [this] {
            return m_stop.load(std::memory_order_acquire) ||
                   m_head.load(std::memory_order_acquire) != m_tail.load(std::memory_order_acquire);
        });

        const uint64_t tail = m_tail.load(std::memory_order_relaxed);
        const uint64_t head = m_head.load(std::memory_order_acquire);

        if (head == tail) {
            if (m_stop.load(std::memory_order_acquire)) break;
            continue;
        }

        if (m_full.load(std::memory_order_relaxed)) {
            // Past the RIFF limit. Keep the file valid: drop the backlog rather
            // than write a length the header cannot express. Each frame is
            // discarded exactly once because the drain advances m_tail, so
            // counting head - tail here cannot double count.
            m_dropped.fetch_add(head - tail, std::memory_order_relaxed);
            m_tail.store(head, std::memory_order_release);
            continue;
        }

        const size_t available = static_cast<size_t>(head - tail);
        const size_t take = available < IoChunkFrames ? available : IoChunkFrames;
        const uint64_t incoming = static_cast<uint64_t>(take) * Channels * sizeof(int16_t);

        if (m_data_bytes + incoming > MaxDataBytes) {
            m_full.store(true, std::memory_order_relaxed);
            m_dropped.fetch_add(head - tail, std::memory_order_relaxed);
            m_tail.store(head, std::memory_order_release);
            LogError("recording: 4 GiB limit reached, stopping " + m_path);
            continue;
        }

        for (size_t f = 0; f < take; f++) {
            const size_t src = static_cast<size_t>((tail + f) & RingMask) * Channels;
            chunk[f * Channels + 0] = m_ring[src + 0];
            chunk[f * Channels + 1] = m_ring[src + 1];
        }

        lock.unlock();
        m_file.write(reinterpret_cast<const char *>(chunk.data()), static_cast<std::streamsize>(incoming));
        const bool wrote = m_file.good();
        lock.lock();

        m_tail.store(tail + take, std::memory_order_release);

        if (wrote) {
            m_data_bytes += incoming;
        } else {
            m_full.store(true, std::memory_order_relaxed);
            LogError("recording: write failed, stopping " + m_path);
        }
    }
}

void VoiceRecorder::Stop() {
    if (!m_active.exchange(false, std::memory_order_acq_rel)) return;

    m_stop.store(true, std::memory_order_release);
    {
        std::lock_guard<std::mutex> lock(m_wake_mutex);
    }
    m_wake.notify_all();

    if (m_writer.joinable()) m_writer.join();

    PatchHeader();
}

void VoiceRecorder::PatchHeader() {
    if (!m_file.is_open()) return;

    const auto frame_bytes = static_cast<uint64_t>(Channels * (Bits / 8));
    const uint32_t data_bytes = static_cast<uint32_t>(
        m_data_bytes > MaxDataBytes ? MaxDataBytes : m_data_bytes);

    unsigned char header[HeaderBytes] = {};
    BuildWavHeader(header, data_bytes);

    m_file.seekp(0, std::ios::beg);
    m_file.write(reinterpret_cast<const char *>(header), HeaderBytes);
    m_file.flush();
    const bool good = m_file.good();
    m_file.close();

    const double seconds = frame_bytes == 0 ? 0.0 : static_cast<double>(m_data_bytes) /
                                                      (static_cast<double>(SampleRate) * frame_bytes);
    const uint64_t dropped = m_dropped.load(std::memory_order_relaxed);

    char summary[192] = {};
    std::snprintf(summary, sizeof(summary), "recorded %s (%.1f s)", m_path.c_str(), seconds);
    LogInfo(summary);

    if (dropped) {
        LogInfo("recording: " + std::to_string(dropped) + " frames dropped, the disk fell behind");
    }
    if (!good) LogError("recording: close failed for " + m_path);

    // The ring is deliberately not freed here. Push() runs in the audio
    // callback and can still be inside its copy loop when Stop() returns from
    // the join, so freeing the buffer would hand a live write to the
    // allocator. Keeping it also means a second call reuses the same 1 MiB
    // instead of allocating during Start.
}

bool VoiceRecorder::IsRecording() const noexcept {
    return m_active.load(std::memory_order_relaxed);
}

uint64_t VoiceRecorder::GetDroppedFrames() const noexcept {
    return m_dropped.load(std::memory_order_relaxed);
}

std::string VoiceRecorder::GetPath() const {
    return m_path;
}

#endif
