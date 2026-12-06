#include "startup.hpp"

#include <glibmm/ustring.h>
#include <glibmm/regex.h>

#include "abaddon.hpp"

// These three decode Discord's own page. When they break it is because the page
// changed, not because the code is wrong, so each one returns "no idea" rather
// than throwing: a stale scraper must not be able to stop the client starting.

namespace {

// Netscape cookie file format, one line per cookie, tab separated. Field 5 is
// the name, 6 the value.
std::optional<std::pair<std::string, std::string>> ParseCookie(const Glib::ustring &str) {
    auto regex = Glib::Regex::create("\\t");
    const std::vector<Glib::ustring> split = regex->split(str);
    if (split.size() < 7) return {};

    return { { split[5], split[6] } };
}

std::optional<Glib::ustring> GetJavascriptFileFromAppPage(const Glib::ustring &contents) {
    auto regex = Glib::Regex::create(R"(/assets/sentry.*?\.js)");

    Glib::MatchInfo match;
    if (regex->match(contents, match)) {
        return match.fetch(0);
    }

    return {};
}

std::optional<std::uint32_t> GetBuildNumberFromJSURL(const Glib::ustring &url, const std::string &cookie) {
    http::request req(http::REQUEST_GET, "https://discord.com" + url);
    req.set_header("Accept-Language", "en-US,en;q=0.9");
    req.set_header("Sec-Fetch-Dest", "document");
    req.set_header("Sec-Fetch-Mode", "navigate");
    req.set_header("Sec-Fetch-Site", "none");
    req.set_header("Sec-Fetch-User", "?1");
    req.set_user_agent(Abaddon::Get().GetSettings().UserAgent);

    curl_easy_setopt(req.get_curl(), CURLOPT_COOKIE, cookie.c_str());

    auto res = req.execute();
    if (res.error) return {};

    auto regex = Glib::Regex::create(R"(buildNumber","(\d+))");
    Glib::MatchInfo match;
    Glib::ustring string = res.text;
    if (regex->match(string, match)) {
        const auto str_value = match.fetch(1);
        try {
            return std::stoul(str_value);
        } catch (...) { return {}; }
    }

    return {};
}

// Returns the cookie header and the app page body. The body is a by-product:
// the build number lives in a script tag inside it.
std::pair<std::optional<std::string>, std::string> GetCookieTask() {
    http::request req(http::REQUEST_GET, "https://discord.com/app");
    req.set_header("Accept-Language", "en-US,en;q=0.9");
    req.set_header("Sec-Fetch-Dest", "document");
    req.set_header("Sec-Fetch-Mode", "navigate");
    req.set_header("Sec-Fetch-Site", "none");
    req.set_header("Sec-Fetch-User", "?1");
    req.set_user_agent(Abaddon::Get().GetSettings().UserAgent);

    curl_easy_setopt(req.get_curl(), CURLOPT_COOKIEFILE, "");

    auto res = req.execute();
    if (res.error) return {};

    curl_slist *slist = nullptr;
    if (curl_easy_getinfo(req.get_curl(), CURLINFO_COOKIELIST, &slist) != CURLE_OK) {
        return {};
    }

    std::string dcfduid;
    std::string sdcfduid;
    std::string cfruid;
    std::string cfuvid;

    for (auto *cur = slist; cur != nullptr; cur = cur->next) {
        const auto cookie = ParseCookie(cur->data);
        if (cookie.has_value()) {
            if (cookie->first == "__dcfduid") {
                dcfduid = cookie->second;
            } else if (cookie->first == "__sdcfduid") {
                sdcfduid = cookie->second;
            } else if (cookie->first == "__cfruid") {
                cfruid = cookie->second;
            } else if (cookie->first == "_cfuvid") {
                cfuvid = cookie->second;
            }
        }
    }
    curl_slist_free_all(slist);

    if (!dcfduid.empty() && !sdcfduid.empty()) {
        return { "__dcfduid=" + dcfduid + "; __sdcfduid=" + sdcfduid + "; __cfruid=" + cfruid + "; _cfuvid=" + cfuvid, res.text };
    }

    return {};
}

} // namespace

ConnectionInfo FetchConnectionInfo() {
    ConnectionInfo info;

    auto [opt_cookie, app_page] = GetCookieTask();
    info.Cookie = opt_cookie;
    if (!opt_cookie.has_value()) return info;

    const auto js_url = GetJavascriptFileFromAppPage(app_page);
    if (!js_url.has_value()) return info;

    info.BuildNumber = GetBuildNumberFromJSURL(*js_url, *opt_cookie);
    return info;
}
