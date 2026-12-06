#pragma once

#include <cstdint>
#include <optional>
#include <string>

// The two pieces of connection metadata Discord wants alongside a token: the
// cloudflare cookies handed out by the app page, and the client build number
// embedded in whichever sentry bundle that page currently points at.
//
// Both are scraped, both can fail on their own, and neither is worth blocking
// the window for. They used to arrive through a modal dialog that ran before
// the window was usable, and a failed scrape produced two more modals on top -
// so a launch with no network showed nothing but three OK buttons. The values
// are cached in settings now and refreshed in the background.
struct ConnectionInfo {
    std::optional<std::string> Cookie;
    std::optional<std::uint32_t> BuildNumber;
};

// Blocking: performs two HTTPS requests. Call it from a worker thread.
ConnectionInfo FetchConnectionInfo();
