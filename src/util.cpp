#include "util.hpp"

#include <array>
#include <cstring>
#include <filesystem>

#include <gtkmm.h>

#ifdef _WIN32
#include <dwmapi.h>
#include <gdk/gdkwin32.h>
#include <windows.h>

#include <unordered_set>

namespace {
// HWNDs already handled. A destroyed window's handle can be reused, and
// re-applying the same attributes to a new window is harmless, so this is only
// here to keep the sweep from doing work it has already done.
std::unordered_set<HWND> g_darkened;

void DarkenHwnd(HWND hwnd, GtkWidget *widget) {
    if (!hwnd) return;

    // 20 is DWMWA_USE_IMMERSIVE_DARK_MODE on Windows 10 2004 and later, 19 is
    // the same attribute on 1809-1909. Whichever the OS knows, it wants it set
    // before the caption is first painted; setting both is cheaper than
    // querying the build number, and the unknown one just fails.
    BOOL dark = TRUE;
    if (FAILED(DwmSetWindowAttribute(hwnd, 20, &dark, sizeof(dark))))
        DwmSetWindowAttribute(hwnd, 19, &dark, sizeof(dark));

    // The exact-colour attributes only exist on Windows 11 22000+. On Windows 10
    // they return E_INVALIDARG and are ignored, and the immersive flag above has
    // already done the job.
    //
    // DWM wants a COLORREF, which is 0x00BBGGRR - the reverse of the byte order
    // GDK hands out. Read through the C API because the hook hands back a raw
    // GtkWidget: widgets wrapped from C are not always backed by a Gtk::Window
    // instance, and C++ downcasts on them are not safe here.
    auto *style = gtk_widget_get_style_context(widget);
    GdkRGBA bg;
    GdkRGBA fg;
    gtk_style_context_get_background_color(style, GTK_STATE_FLAG_NORMAL, &bg);
    gtk_style_context_get_color(style, GTK_STATE_FLAG_NORMAL, &fg);

    const auto to_colorref = [](const GdkRGBA &c) -> COLORREF {
        return RGB(static_cast<BYTE>(c.red * 255.0 + 0.5),
            static_cast<BYTE>(c.green * 255.0 + 0.5),
            static_cast<BYTE>(c.blue * 255.0 + 0.5));
    };

    const auto caption = to_colorref(bg);
    const auto text = to_colorref(fg);

    DwmSetWindowAttribute(hwnd, 35, &caption, sizeof(caption)); // DWMWA_CAPTION_COLOR
    DwmSetWindowAttribute(hwnd, 36, &text, sizeof(text));       // DWMWA_TEXT_COLOR
    DwmSetWindowAttribute(hwnd, 34, &caption, sizeof(caption)); // DWMWA_BORDER_COLOR

    // Harmless when the attributes landed before the first paint, essential if
    // they did not: DWM does not recompute the non-client area just because an
    // attribute changed.
    SetWindowPos(hwnd, nullptr, 0, 0, 0, 0,
        SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED);
}

void DarkenWindow(Gtk::Window &window) {
    auto gdk_window = window.get_window();
    if (!gdk_window) return;

    const auto hwnd = static_cast<HWND>(gdk_win32_window_get_handle(gdk_window->gobj()));
    if (!hwnd) return;
    if (!g_darkened.insert(hwnd).second) return;

    DarkenHwnd(hwnd, GTK_WIDGET(window.gobj()));
}

// The attribute only takes effect if it is set before the window is first
// painted. A timer is always too late - the dialog is mapped and drawn inside
// the same main-loop iteration that created it - and SWP_FRAMECHANGED does not
// make DWM reconsider on Windows 10. So this hangs off the realize signal
// instead: GTK creates the HWND there, GdkWindow::show only comes later at map
// time, and the caption is still unpainted. Hooking map is one step too late
// because GtkWindow's class handler shows the GdkWindow before the signal runs.
//
// An emission hook is the only way to catch every GtkWindow without touching
// the 33 places that construct dialogs. The instance is params[0] for every
// signal, and returning TRUE keeps the hook installed.
gboolean OnWindowRealize(GSignalInvocationHint *, guint n_params, const GValue *params, gpointer) {
    if (n_params < 1) return TRUE;

    auto *object = g_value_get_object(&params[0]);
    if (object != nullptr && GTK_IS_WINDOW(object))
        DarkenWindow(*Glib::wrap(GTK_WINDOW(object)));

    return TRUE;
}

// Backstop for windows the hook could not see: ones already mapped before the
// hook was installed, and anything GTK maps without emitting through this path.
// Early-outs on the set lookup, so after the first second it is a no-op.
bool Sweep() {
    for (auto *window : Gtk::Window::list_toplevels()) {
        if (window) DarkenWindow(*window);
    }
    return true;
}
} // namespace
#endif

void ApplyDarkTitlebar(Gtk::Window &window) {
#ifdef _WIN32
    static bool installed = false;
    if (!installed) {
        installed = true;
        // g_signal_add_emission_hook takes a signal id, not a name. Looking up
        // "realize" against GTK_TYPE_WINDOW resolves to GtkWidget's signal, so
        // the hook fires for every realized window and nothing else.
        const auto realize_id = g_signal_lookup("realize", GTK_TYPE_WINDOW);
        if (realize_id != 0)
            g_signal_add_emission_hook(realize_id, 0, OnWindowRealize, nullptr, nullptr);
        Glib::signal_timeout().connect([]() { return Sweep(); }, 400);
    }

    // The main window asks for this in its constructor, when it has no HWND
    // yet. The hook above will catch it at realize time like everything else;
    // this only covers the case where it was already realized.
    if (window.get_window()) DarkenWindow(window);
#else
    (void) window;
#endif
}

void LaunchBrowser(const Glib::ustring &url) {
    GError *err = nullptr;
    if (!gtk_show_uri_on_window(nullptr, url.c_str(), GDK_CURRENT_TIME, &err))
        printf("failed to open uri: %s\n", err->message);
}

void GetImageDimensions(int inw, int inh, int &outw, int &outh, int clampw, int clamph) {
    const auto frac = static_cast<float>(inw) / static_cast<float>(inh);

    outw = inw;
    outh = inh;

    if (outw > clampw) {
        outw = clampw;
        outh = clampw / frac;
    }

    if (outh > clamph) {
        outh = clamph;
        outw = clamph * frac;
    }
}

std::vector<uint8_t> ReadWholeFile(const std::string &path) {
    std::vector<uint8_t> ret;
    FILE *fp = std::fopen(path.c_str(), "rb");
    if (fp == nullptr)
        return ret;
    std::fseek(fp, 0, SEEK_END);
    int len = std::ftell(fp);
    std::rewind(fp);
    ret.resize(len);
    std::fread(ret.data(), 1, ret.size(), fp);
    std::fclose(fp);
    return ret;
}

std::string HumanReadableBytes(uint64_t bytes) {
    constexpr static const char *x[] = { "B", "KB", "MB", "GB", "TB" };
    double value = static_cast<double>(bytes);
    int order = 0;
    while (value >= 1000.0 && order < 4) { // 4=len(x)-1
        value /= 1000.0;
        order++;
    }

    if (order == 0) return std::to_string(bytes) + "B";

    // One decimal below ten and none above: "2.5KB" is a measurement, "2KB" is a
    // rounding of it, and the only reader of this number is someone deciding
    // whether clearing the cache was worth it.
    std::ostringstream ss;
    ss << std::fixed << std::setprecision(value < 10.0 ? 1 : 0) << value << x[order];
    return ss.str();
}

int GetTimezoneOffset() {
    std::time_t secs;
    std::time(&secs);
    std::tm *tptr = std::localtime(&secs);
    std::time_t local_secs = std::mktime(tptr);
    tptr = std::gmtime(&secs);
    std::time_t gmt_secs = std::mktime(tptr);
    return static_cast<int>(local_secs - gmt_secs);
}

Glib::ustring FormatUnixEpoch(gint64 time, const std::string &fmt) {
    auto dt = Glib::wrap(g_date_time_new_from_unix_local(time));

#ifdef _WIN32
    std::tm tm {};
    tm.tm_year = dt.get_year() - 1900; // tm_year is years since 1900
    tm.tm_mon = dt.get_month() - 1;    // tm_mon is 0-based
    tm.tm_mday = dt.get_day_of_month();
    tm.tm_hour = dt.get_hour();
    tm.tm_min = dt.get_minute();
    tm.tm_sec = dt.get_second();
    tm.tm_isdst = -1;

    mktime(&tm);
    std::array<char, 512> tmp {};
    std::strftime(tmp.data(), sizeof(tmp), fmt.c_str(), &tm);
    return tmp.data();
#else
    return dt.format(fmt);
#endif
}

Glib::ustring FormatISO8601(const std::string &in, int extra_offset, const std::string &fmt) {
    const auto epoch = Glib::DateTime::create_from_iso8601(in).add_seconds(extra_offset).to_unix();
    return FormatUnixEpoch(epoch);
}

void ScrollListBoxToSelected(Gtk::ListBox &list) {
    auto cb = [&list]() -> bool {
        const auto selected = list.get_selected_row();
        if (selected == nullptr) return false;
        int x, y;
        selected->translate_coordinates(list, 0, 0, x, y);
        if (y < 0) return false;
        const auto adj = list.get_adjustment();
        if (!adj) return false;
        int min, nat;
        selected->get_preferred_height(min, nat);
        adj->set_value(y - (adj->get_page_size() - nat) / 2.0);

        return false;
    };
    Glib::signal_idle().connect(sigc::track_obj(cb, list));
}

// surely theres a better way to do this
bool StringContainsCaseless(const Glib::ustring &str, const Glib::ustring &sub) {
    const auto regex = Glib::Regex::create(Glib::Regex::escape_string(sub), Glib::REGEX_CASELESS);
    return regex->match(str);
}

std::string IntToCSSColor(int color) {
    int r = (color & 0xFF0000) >> 16;
    int g = (color & 0x00FF00) >> 8;
    int b = (color & 0x0000FF) >> 0;
    std::stringstream ss;
    ss << std::hex << std::setw(2) << std::setfill('0') << r
       << std::hex << std::setw(2) << std::setfill('0') << g
       << std::hex << std::setw(2) << std::setfill('0') << b;
    return ss.str();
}

Gdk::RGBA IntToRGBA(int color) {
    Gdk::RGBA ret;
    ret.set_red(((color & 0xFF0000) >> 16) / 255.0);
    ret.set_green(((color & 0x00FF00) >> 8) / 255.0);
    ret.set_blue(((color & 0x0000FF) >> 0) / 255.0);
    ret.set_alpha(255.0);
    return ret;
}

// so widgets can modify the menu before it is displayed
// maybe theres a better way to do this idk
void AddWidgetMenuHandler(Gtk::Widget *widget, Gtk::Menu &menu, const sigc::slot<void()> &pre_callback) {
    sigc::signal<void()> signal;
    signal.connect(pre_callback);
    widget->signal_button_press_event().connect([&menu, signal](GdkEventButton *ev) -> bool {
        if (ev->type == GDK_BUTTON_PRESS && ev->button == GDK_BUTTON_SECONDARY) {
            signal.emit();
            menu.popup_at_pointer(reinterpret_cast<const GdkEvent *>(ev));
            return true;
        }
        return false;
        // clang-format off
    }, false);
    // clang-format on
}

std::vector<std::string> StringSplit(const std::string &str, const char *delim) {
    std::vector<std::string> parts;
    char *token = std::strtok(const_cast<char *>(str.c_str()), delim);
    while (token != nullptr) {
        parts.emplace_back(token);
        token = std::strtok(nullptr, delim);
    }
    return parts;
}

std::string GetExtension(std::string url) {
    url = StringSplit(url, "?")[0];
    url = StringSplit(url, "/").back();
    return url.find('.') != std::string::npos ? url.substr(url.find_last_of('.')) : "";
}

bool IsURLViewableImage(const std::string &url) {
    std::string lw_url = url;
    std::transform(lw_url.begin(), lw_url.end(), lw_url.begin(), ::tolower);

    const auto ext = GetExtension(lw_url);
    static const char *exts[] = { ".jpeg",
                                  ".jpg",
                                  ".png", nullptr };
    const char *str = ext.c_str();
    for (int i = 0; exts[i] != nullptr; i++)
        if (strcmp(str, exts[i]) == 0)
            return true;
    return false;
}

void AddPointerCursor(Gtk::Widget &widget) {
    widget.signal_realize().connect([&widget]() {
        auto window = widget.get_window();
        auto display = window->get_display();
        auto cursor = Gdk::Cursor::create(display, "pointer");
        window->set_cursor(cursor);
    });
}

bool util::IsFolder(std::string_view path) {
    std::error_code ec;
    const auto status = std::filesystem::status(path, ec);
    if (ec) return false;
    return status.type() == std::filesystem::file_type::directory;
}

bool util::IsFile(std::string_view path) {
    std::error_code ec;
    const auto status = std::filesystem::status(path, ec);
    if (ec) return false;
    return status.type() == std::filesystem::file_type::regular;
}

constexpr bool IsLeapYear(int year) {
    if (year % 4 != 0) return false;
    if (year % 100 != 0) return true;
    return (year % 400) == 0;
}

constexpr static int SecsPerMinute = 60;
constexpr static int SecsPerHour = 3600;
constexpr static int SecsPerDay = 86400;
constexpr static std::array<int, 12> DaysOfMonth = { 31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31 };

// may god smite whoever is responsible for the absolutely abominable api that is C time functions
// i shouldnt have to write this. mktime ALMOST works but it adds the current timezone offset. WHY???
uint64_t util::TimeToEpoch(int year, int month, int day, int hour, int minute, int seconds) {
    uint64_t secs = 0;
    for (int y = 1970; y < year; ++y)
        secs += (IsLeapYear(y) ? 366 : 365) * SecsPerDay;
    for (int m = 1; m < month; ++m) {
        secs += DaysOfMonth[m - 1] * SecsPerDay;
        if (m == 2 && IsLeapYear(year)) secs += SecsPerDay;
    }
    secs += (day - 1) * SecsPerDay;
    secs += hour * SecsPerHour;
    secs += minute * SecsPerMinute;
    secs += seconds;
    return secs;
}
