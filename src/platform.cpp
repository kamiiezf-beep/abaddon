#include "platform.hpp"
#include <config.h>
#include <filesystem>
#include <fstream>
#include <string>

#ifdef __APPLE__
    #include <unistd.h>
#endif
#ifdef __linux__
    #include "util.hpp"
#endif

#include <spdlog/spdlog.h>

using namespace std::literals::string_literals;

#if defined(_WIN32)
    #include <pango/pangocairo.h>
    #include <pango/pangofc-fontmap.h>
    #include <gdk/gdkwin32.h>
    #include <gtkmm/window.h>
    #if defined(_MSC_VER)
        #include <ShlObj_core.h>
    #else
        #include <shlobj.h>
    #endif
    #include <Shlwapi.h>
    #include <Windows.h>
    #pragma comment(lib, "Shlwapi.lib")
bool Platform::SetupFonts() {
    using namespace std::string_literals;

    char buf[MAX_PATH] { 0 };
    GetCurrentDirectoryA(MAX_PATH, buf);
    {
        // thanks @WorkingRobot for da help :^))

        std::ifstream template_stream(buf + R"(\fonts\fonts.template.conf)"s);
        std::ofstream conf_stream(buf + R"(\fonts\fonts.conf)"s);
        if (!template_stream.good()) {
            printf("can't open fonts/fonts.template.conf\n");
            return false;
        }
        if (!conf_stream.good()) {
            printf("can't open write to fonts.conf\n");
            return false;
        }

        std::string line;
        while (std::getline(template_stream, line)) {
            if (line == "<!--(CONFD)-->")
                conf_stream << "<include ignore_missing=\"no\">" << (buf + R"(\fonts\conf.d)"s) << "</include>";
            else
                conf_stream << line;
            conf_stream << '\n';
        }
    }

    auto fc = FcConfigCreate();
    FcConfigSetCurrent(fc);
    FcConfigParseAndLoad(fc, const_cast<FcChar8 *>(reinterpret_cast<const FcChar8 *>((buf + R"(\fonts\fonts.conf)"s).c_str())), true);
    FcConfigAppFontAddDir(fc, const_cast<FcChar8 *>(reinterpret_cast<const FcChar8 *>((buf + "\\fonts"s).c_str())));

    char fonts_path[MAX_PATH];
    if (SHGetFolderPathA(nullptr, CSIDL_FONTS, nullptr, SHGFP_TYPE_CURRENT, fonts_path) == S_OK) {
        FcConfigAppFontAddDir(fc, reinterpret_cast<FcChar8 *>(fonts_path));
    }

    auto map = pango_cairo_font_map_new_for_font_type(CAIRO_FONT_TYPE_FT);
    pango_fc_font_map_set_config(reinterpret_cast<PangoFcFontMap *>(map), fc);
    pango_cairo_font_map_set_default(reinterpret_cast<PangoCairoFontMap *>(map));

    return true;
}
#else
bool Platform::SetupFonts() {
    return true;
}
#endif

#if defined(_WIN32)
std::string Platform::FindResourceFolder() {
    return ".";
}

std::string Platform::FindConfigFile() {
    const auto x = std::getenv("ABADDON_CONFIG");
    if (x != nullptr)
        return x;
    return "./abaddon.ini";
}

std::string Platform::FindStateCacheFolder() {
    return ".";
}

#elif defined(__linux__) || defined(__FreeBSD__) || defined(__OpenBSD__)
std::string Platform::FindResourceFolder() {
    static std::string found_path;
    static bool found = false;
    if (found) return found_path;

    const auto home_env = std::getenv("HOME");
    if (home_env != nullptr) {
        const static std::string home_path = home_env + "/.local/share/abaddon"s;

        for (const auto &path : { "."s, home_path, std::string(ABADDON_DEFAULT_RESOURCE_DIR) }) {
            if (util::IsFolder(path + "/res") && util::IsFolder(path + "/css")) {
                found_path = path;
                found = true;
                return found_path;
            }
        }
    }

    spdlog::get("discord")->warn("cant find a resources folder, will try to load from cwd");
    found_path = ".";
    found = true;
    return found_path;
}

std::string Platform::FindConfigFile() {
    const auto cfg = std::getenv("ABADDON_CONFIG");
    if (cfg != nullptr) return cfg;

    // use config present in cwd first
    if (util::IsFile("./abaddon.ini"))
        return "./abaddon.ini";

    if (const auto home_env = std::getenv("HOME")) {
        // use ~/.config if present
        if (auto home_path = home_env + "/.config/abaddon/abaddon.ini"s; util::IsFile(home_path)) {
            return home_path;
        }

        // fallback to ~/.config if the directory exists/can be created
        std::error_code ec;
        const auto home_path = home_env + "/.config/abaddon"s;
        if (!util::IsFolder(home_path))
            std::filesystem::create_directories(home_path, ec);
        if (util::IsFolder(home_path))
            return home_path + "/abaddon.ini";
    }

    // fallback to cwd if cant find + cant make in ~/.config
    spdlog::get("discord")->warn("can't find configuration file!");
    return "./abaddon.ini";
}

std::string Platform::FindStateCacheFolder() {
    const auto home_env = std::getenv("HOME");
    if (home_env != nullptr) {
        auto home_path = home_env + "/.cache/abaddon"s;
        std::error_code ec;
        if (!util::IsFolder(home_path))
            std::filesystem::create_directories(home_path, ec);
        if (util::IsFolder(home_path))
            return home_path;
    }
    spdlog::get("discord")->warn("can't find cache folder!");
    return ".";
}

#elif defined(__APPLE__)
#include <CoreFoundation/CoreFoundation.h>
#include <pwd.h>
#include <sys/param.h>
#include <sys/stat.h>
std::string Platform::FindResourceFolder() {
    static std::string found_path;
    static bool found = false;
    if (found) return found_path;

    CFURLRef resourceURL = CFBundleCopyResourcesDirectoryURL(CFBundleGetMainBundle());
    char resourcePath[PATH_MAX];
    if (CFURLGetFileSystemRepresentation(resourceURL, true, (UInt8 *)resourcePath, PATH_MAX)) {
        if (resourceURL != NULL) {
            CFRelease(resourceURL);
        }
        found_path = resourcePath;
        found = true;
        return found_path;
    }

    spdlog::get("discord")->warn("cant find a resources folder, will try to load from cwd");
    found_path = ".";
    found = true;
    return found_path;
}

std::string Platform::FindConfigFile() {
    const auto cfg = std::getenv("ABADDON_CONFIG");
    if (cfg != nullptr) return cfg;

    passwd *home = getpwuid(getuid());
    const char *homeDir = home->pw_dir;

    char appSupportPath[PATH_MAX];
    snprintf(appSupportPath, sizeof(appSupportPath), "%s/Library/Application Support", homeDir);

    char homefolder_path[PATH_MAX];
    snprintf(homefolder_path, sizeof(homefolder_path), "%s/%s", appSupportPath, "com.github.uowuo.abaddon");

    if (mkdir(homefolder_path, 0755) == 0) {
        spdlog::get("discord")->warn("created Application Support dir");
    }
    
    char home_path[PATH_MAX];
    snprintf(home_path, sizeof(home_path), "%s/%s", homefolder_path, "/abaddon.ini");
    
    return home_path;
}

std::string Platform::FindStateCacheFolder() {
    
    passwd *home = getpwuid(getuid());
    const char *homeDir = home->pw_dir;

    char appSupportPath[PATH_MAX];
    snprintf(appSupportPath, sizeof(appSupportPath), "%s/Library/Application Support", homeDir);

    char home_path[PATH_MAX];
    snprintf(home_path, sizeof(home_path), "%s/%s", appSupportPath, "com.github.uowuo.abaddon");

    return home_path;
}


#else
std::string Platform::FindResourceFolder() {
    spdlog::get("discord")->warn("unknown OS, trying to load resources from cwd");
    return ".";
}

std::string Platform::FindConfigFile() {
    const auto x = std::getenv("ABADDON_CONFIG");
    if (x != nullptr)
        return x;
    spdlog::get("discord")->warn("unknown OS, trying to load config from cwd");
    return "./abaddon.ini";
}

std::string Platform::FindStateCacheFolder() {
    spdlog::get("discord")->warn("unknown OS, setting state cache folder to cwd");
    return ".";
}
#endif

// GTK's own gtk_window_get_position and gtk_window_move do not agree with each
// other on a client-side-decorated window: the position reads back a couple of
// pixels inside the frame and a move is applied a title strip above where it was
// asked for, so saving one and replaying the other walks the window up the screen
// a little on every launch. The rectangle below is the one the OS moves, which
// makes a save and a restore the same measurement instead of two approximations.
#if defined(_WIN32)
namespace {
HWND WindowHandle(Gtk::Window &window) {
    auto gdk_window = window.get_window();
    if (!gdk_window) return nullptr;
    return reinterpret_cast<HWND>(gdk_win32_window_get_handle(gdk_window->gobj()));
}
} // namespace

bool Platform::GetWindowRectangle(Gtk::Window &window, int &x, int &y, int &width, int &height) {
    const auto handle = WindowHandle(window);
    if (handle == nullptr) return false;

    RECT rect;
    if (GetWindowRect(handle, &rect) == FALSE) return false;

    x = rect.left;
    y = rect.top;
    width = rect.right - rect.left;
    height = rect.bottom - rect.top;
    return true;
}

bool Platform::SetWindowPosition(Gtk::Window &window, int x, int y) {
    const auto handle = WindowHandle(window);
    if (handle == nullptr) return false;

    // SWP_NOSIZE: the restored size is the window's own business. SWP_NOZORDER:
    // moving a window is not raising it. SWP_NOACTIVATE: a launch that restores a
    // place must not steal focus from whatever the user was doing.
    return SetWindowPos(handle, nullptr, x, y, 0, 0, SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE) != FALSE;
}

bool Platform::SystemPrefersMotion() {
    // SPI_GETCLIENTAREAANIMATION is the "Show animations in Windows" checkbox -
    // the same answer the Settings app's Ease of Access page writes, and the one
    // that also covers the accessibility surfaces that raise it for a user who
    // asked for reduced motion elsewhere. A failed query returns true: a launch
    // that cannot read the preference should not invent "off" for someone who
    // never asked for it.
    BOOL animates = TRUE;
    if (SystemParametersInfoW(SPI_GETCLIENTAREAANIMATION, 0, &animates, 0) == FALSE) return true;
    return animates != FALSE;
}
#else
bool Platform::GetWindowRectangle(Gtk::Window &window, int &x, int &y, int &width, int &height) {
    if (window.get_window() == nullptr) return false;

    window.get_position(x, y);
    window.get_size(width, height);
    return true;
}

bool Platform::SetWindowPosition(Gtk::Window &window, int x, int y) {
    if (window.get_window() == nullptr) return false;

    window.move(x, y);
    return true;
}

bool Platform::SystemPrefersMotion() {
    // GTK has no portable "is the desktop animating" answer that covers X11,
    // Wayland, macOS and the various reduced-motion surfaces, so a platform
    // without one defers to the client's own On state rather than guessing.
    // What must not happen is a silent Off: a user on a desktop that never
    // asked about motion gets the motion it already tolerates.
    return true;
}
#endif

// Two copies of this client over one abaddon.ini is two writers to the same file,
// two readers of one cache directory and two recordings landing in one folder with
// the same name pattern. The claim is a named mutex: the handle is the whole
// record of it, so a crash, a kill and a clean exit all release it at the same
// moment and the next launch is never refused because the last one died badly.
#if defined(_WIN32)
namespace {
HANDLE g_single_instance = nullptr;

bool IsThisImage(DWORD process_id) {
    const HANDLE process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, process_id);
    if (process == nullptr) return false;

    wchar_t theirs[MAX_PATH] { 0 };
    DWORD theirs_len = MAX_PATH;
    wchar_t ours[MAX_PATH] { 0 };
    const DWORD ours_len = GetModuleFileNameW(nullptr, ours, MAX_PATH);

    const bool same = QueryFullProcessImageNameW(process, 0, theirs, &theirs_len) != FALSE
        && ours_len > 0
        && _wcsicmp(ours, theirs) == 0;
    CloseHandle(process);
    return same;
}

// Matching the image path rather than the title means a window belonging to some
// other program called Abaddon is never raised in place of the client.
struct WindowSearch {
    HWND found = nullptr;
};

BOOL CALLBACK FindClientWindow(HWND hwnd, LPARAM param) {
    auto *search = reinterpret_cast<WindowSearch *>(param);

    if (!IsWindowVisible(hwnd)) return TRUE;
    if (GetWindow(hwnd, GW_OWNER) != nullptr) return TRUE; // a dialog or a menu
    if (GetWindowTextLengthW(hwnd) == 0) return TRUE;

    DWORD process_id = 0;
    if (GetWindowThreadProcessId(hwnd, &process_id) == 0) return TRUE;
    if (!IsThisImage(process_id)) return TRUE;

    search->found = hwnd;
    return FALSE;
}
} // namespace

bool Platform::ClaimSingleInstance(const wchar_t *name) {
    if (g_single_instance != nullptr) return true; // this process already holds it

    const HANDLE mutex = CreateMutexW(nullptr, FALSE, name);
    // Cannot create it: the answer is unknown, and an unknown answer must never
    // keep the user out of their client.
    if (mutex == nullptr) return true;

    if (GetLastError() == ERROR_ALREADY_EXISTS) {
        CloseHandle(mutex);
        return false;
    }

    // Held for the lifetime of the process, deliberately never closed.
    g_single_instance = mutex;
    return true;
}

bool Platform::ActivateExistingInstance() {
    WindowSearch search;
    EnumWindows(FindClientWindow, reinterpret_cast<LPARAM>(&search));
    if (search.found == nullptr) return false;

    // SetForegroundWindow on a minimised window raises an icon, not a window.
    if (IsIconic(search.found)) ShowWindow(search.found, SW_RESTORE);

    // Windows only lets the foreground process hand the foreground on, and the
    // process asking here is the one being closed - it is not the foreground.
    // Attaching to the foreground thread's input queue borrows that right for
    // the length of these calls, and it is detached again either way.
    const HWND foreground = GetForegroundWindow();
    const DWORD foreground_thread = foreground != nullptr ? GetWindowThreadProcessId(foreground, nullptr) : 0;
    const DWORD this_thread = GetCurrentThreadId();
    const bool attached = foreground_thread != 0
        && foreground_thread != this_thread
        && AttachThreadInput(this_thread, foreground_thread, TRUE) != FALSE;

    BringWindowToTop(search.found);
    SetForegroundWindow(search.found);
    SetActiveWindow(search.found);

    if (attached) AttachThreadInput(this_thread, foreground_thread, FALSE);
    return true;
}
#else
bool Platform::ClaimSingleInstance(const wchar_t *) {
    return true;
}

bool Platform::ActivateExistingInstance() {
    return false;
}
#endif
