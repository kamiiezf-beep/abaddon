#include "abaddon.hpp"
#include <cstdio>
#include <memory>
#include <spdlog/spdlog.h>
#include <spdlog/cfg/env.h>
#include <spdlog/sinks/stdout_color_sinks.h>
#include <string>
#include <algorithm>
#include <vector>
#include <gtkmm.h>
#include "platform.hpp"
#include "audio/manager.hpp"
#include "discord/discord.hpp"
#include "dialogs/token.hpp"
#include "dialogs/confirm.hpp"
#include "dialogs/setstatus.hpp"
#include "dialogs/friendpicker.hpp"
#include "dialogs/verificationgate.hpp"
#include "dialogs/textinput.hpp"
#include "windows/guildsettingswindow.hpp"
#include "windows/profilewindow.hpp"
#include "windows/pinnedwindow.hpp"
#include "windows/threadswindow.hpp"
#include "windows/voice/voicewindow.hpp"
#include "startup.hpp"
#include "notifications/notifications.hpp"
#include "remoteauth/remoteauthdialog.hpp"
#include "util.hpp"

#include <future>
#include <memory>
#include <filesystem>
#include <system_error>

bool g_stylebook = false;
std::string g_state_probe;

// The connection-info fetch is started once, at startup, and finished whenever
// the two requests come back. Its state lives here rather than in Abaddon so the
// header does not grow a dispatcher and a future that nothing else touches.
namespace {

struct StartupFetch {
    Glib::Dispatcher Dispatcher;
    std::shared_ptr<ConnectionInfo> Result;
    std::shared_ptr<std::future<void>> Future;
};

StartupFetch &GetStartupFetch() {
    // A function-local static, so it is constructed on the main thread the first
    // time RunFirstTimeDiscordStartup() runs - which is what Glib::Dispatcher
    // requires.
    static StartupFetch fetch;
    return fetch;
}

// Where Abaddon writes things that are not settings. Never the program folder,
// which is read-only for a normal user when Abaddon lives in Program Files, and
// never %TEMP%, which anything may sweep while the client is running.
//
// Platform::FindStateCacheFolder() returns "." on Windows, which is the folder the
// exe was launched from - exactly right on Linux and macOS, useless here. The
// per-user equivalent on Windows is %LOCALAPPDATA%, read directly.
std::string UserDataDirectory() {
#ifdef _WIN32
    if (const char *local = std::getenv("LOCALAPPDATA"); local != nullptr && *local != '\0') {
        return std::string(local) + "/abaddon";
    }
#endif

    return Platform::FindStateCacheFolder() + "/abaddon";
}

} // namespace


#if defined(__APPLE__)
#include <CoreFoundation/CoreFoundation.h>

void macOSThemeChanged() {
    CFPropertyListRef appearanceName = CFPreferencesCopyAppValue(CFSTR("AppleInterfaceStyle"), kCFPreferencesAnyApplication);
    if (appearanceName != NULL && CFGetTypeID(appearanceName) == CFStringGetTypeID() && CFStringCompare((CFStringRef)appearanceName, CFSTR("Dark"), 0) == kCFCompareEqualTo) {
        Gtk::Settings::get_default()->set_property("gtk-application-prefer-dark-theme", true);
    } else {
        Gtk::Settings::get_default()->set_property("gtk-application-prefer-dark-theme", false);
    }
}

void macOSThemeChangedCallback(CFNotificationCenterRef center, void *observer, CFStringRef name, const void *object, CFDictionaryRef userInfo) {
    macOSThemeChanged();
}
#endif

#ifdef WITH_LIBHANDY
#include <handy.h>
#endif

#ifdef _WIN32
#pragma comment(lib, "crypt32.lib")
#endif

Abaddon::Abaddon()
    : m_settings(Platform::FindConfigFile())
    , m_discord(GetSettings().UseMemoryDB) // stupid but easy
    , m_emojis(GetResPath("/emojis.db"))
#ifdef WITH_VOICE
    , m_audio(GetSettings().Backends)
#endif
{
    LoadFromSettings();

    // todo: set user agent for non-client(?)
    std::string ua = GetSettings().UserAgent;
    m_discord.SetUserAgent(ua);
    m_discord.SetDumpReady(GetSettings().DumpReady, UserDataDirectory() + "/gateway");

    // todo rename funcs
    m_discord.signal_gateway_ready_supplemental().connect(sigc::mem_fun(*this, &Abaddon::DiscordOnReady));
    m_discord.signal_message_create().connect(sigc::mem_fun(*this, &Abaddon::DiscordOnMessageCreate));
    m_discord.signal_message_delete().connect(sigc::mem_fun(*this, &Abaddon::DiscordOnMessageDelete));
    m_discord.signal_message_update().connect(sigc::mem_fun(*this, &Abaddon::DiscordOnMessageUpdate));
    m_discord.signal_guild_member_list_update().connect(sigc::mem_fun(*this, &Abaddon::DiscordOnGuildMemberListUpdate));
    m_discord.signal_thread_member_list_update().connect(sigc::mem_fun(*this, &Abaddon::DiscordOnThreadMemberListUpdate));
    m_discord.signal_reaction_add().connect(sigc::mem_fun(*this, &Abaddon::DiscordOnReactionAdd));
    m_discord.signal_reaction_remove().connect(sigc::mem_fun(*this, &Abaddon::DiscordOnReactionRemove));
    m_discord.signal_guild_join_request_create().connect(sigc::mem_fun(*this, &Abaddon::DiscordOnGuildJoinRequestCreate));
    m_discord.signal_thread_update().connect(sigc::mem_fun(*this, &Abaddon::DiscordOnThreadUpdate));
    m_discord.signal_message_sent().connect(sigc::mem_fun(*this, &Abaddon::DiscordOnMessageSent));
    m_discord.signal_disconnected().connect(sigc::mem_fun(*this, &Abaddon::DiscordOnDisconnect));

#ifdef WITH_VOICE
    m_discord.signal_voice_connected().connect(sigc::mem_fun(*this, &Abaddon::OnVoiceConnected));
    m_discord.signal_voice_disconnected().connect(sigc::mem_fun(*this, &Abaddon::OnVoiceDisconnected));
    m_discord.signal_voice_speaking().connect([this](const VoiceSpeakingData &m) {
        spdlog::get("voice")->debug("{} SSRC: {}", m.UserID, m.SSRC);
        m_audio.AddSSRC(m.SSRC);
    });
#endif

    m_discord.signal_channel_accessibility_changed().connect([this](Snowflake id, bool accessible) {
        if (!accessible)
            m_channels_requested.erase(id);
    });
    if (GetSettings().Prefetch) {
        m_discord.signal_message_create().connect([this](const Message &message) {
            if (message.Author.HasAvatar())
                m_img_mgr.Prefetch(message.Author.GetAvatarURL());
            for (const auto &attachment : message.Attachments) {
                if (IsURLViewableImage(attachment.ProxyURL))
                    m_img_mgr.Prefetch(attachment.ProxyURL);
            }
        });
    }

#ifdef WITH_VOICE
    m_audio.SetVADMethod(GetSettings().VAD);
    m_audio.SetBitrate(GetSettings().Bitrate);
#ifdef WITH_RNNOISE
    m_audio.SetSuppressNoise(GetSettings().NoiseSuppression);
#endif
    m_audio.SetMixMono(GetSettings().MixMono);
#endif
}

Abaddon &Abaddon::Get() {
    static Abaddon instance;
    return instance;
}

#ifdef _WIN32
constexpr static guint BUTTON_BACK = 4;
constexpr static guint BUTTON_FORWARD = 5;
#else
constexpr static guint BUTTON_BACK = 8;
constexpr static guint BUTTON_FORWARD = 9;
#endif

static bool HandleButtonEvents(GdkEvent *event, MainWindow *main_window) {
    if (event->type != GDK_BUTTON_PRESS) return false;

    auto *widget = gtk_get_event_widget(event);
    if (widget == nullptr) return false;
    auto *window = gtk_widget_get_toplevel(widget);
    if (static_cast<void *>(window) != static_cast<void *>(main_window->gobj())) return false; // is this the right way???

#ifdef WITH_LIBHANDY
    switch (event->button.button) {
        case BUTTON_BACK:
            main_window->GoBack();
            break;
        case BUTTON_FORWARD:
            main_window->GoForward();
            break;
    }
#endif

    return false;
}

static bool HandleKeyEvents(GdkEvent *event, MainWindow *main_window) {
    if (event->type != GDK_KEY_PRESS) return false;

    auto *widget = gtk_get_event_widget(event);
    if (widget == nullptr) return false;
    auto *window = gtk_widget_get_toplevel(widget);
    if (static_cast<void *>(window) != static_cast<void *>(main_window->gobj())) return false;

    const bool ctrl = (event->key.state & GDK_CONTROL_MASK) == GDK_CONTROL_MASK;
    const bool shft = (event->key.state & GDK_SHIFT_MASK) == GDK_SHIFT_MASK;

    constexpr static guint EXCLUDE_STATES = GDK_CONTROL_MASK | GDK_SHIFT_MASK;

    if (!(event->key.state & EXCLUDE_STATES) && event->key.keyval == GDK_KEY_Alt_L) {
        if (Abaddon::Get().GetSettings().AltMenu) {
            main_window->ToggleMenuVisibility();
        }
    }

#ifdef WITH_LIBHANDY
    if (ctrl) {
        switch (event->key.keyval) {
            case GDK_KEY_Tab:
            case GDK_KEY_KP_Tab:
            case GDK_KEY_ISO_Left_Tab:
                if (shft)
                    main_window->GoToPreviousTab();
                else
                    main_window->GoToNextTab();
                return true;
            case GDK_KEY_1:
            case GDK_KEY_2:
            case GDK_KEY_3:
            case GDK_KEY_4:
            case GDK_KEY_5:
            case GDK_KEY_6:
            case GDK_KEY_7:
            case GDK_KEY_8:
            case GDK_KEY_9:
                main_window->GoToTab(event->key.keyval - GDK_KEY_1);
                return true;
            case GDK_KEY_0:
                main_window->GoToTab(9);
                return true;
        }
    }
#endif

    return false;
}

static void MainEventHandler(GdkEvent *event, void *main_window) {
    if (HandleButtonEvents(event, static_cast<MainWindow *>(main_window))) return;
    if (HandleKeyEvents(event, static_cast<MainWindow *>(main_window))) return;
    gtk_main_do_event(event);
}

void Abaddon::ApplyMotionPreference() {
    auto *settings = gtk_settings_get_default();
    if (settings == nullptr) return;

    // GTK's own switch, not a CSS class or a client-side flag: GTK consults it
    // when it decides whether to run a transition, so one write covers every
    // transition in the sheet and every transition the toolkit itself draws.
    // A palette that names durations cannot override it, which is the point -
    // the user asked for no motion, not for shorter motion.
    g_object_set(settings, "gtk-enable-animations", m_settings.ResolveMotion(), nullptr);
}

int Abaddon::StartGTK() {
    // One instance per id: a second process with the same id is refused by
    // GtkApplication and only activates the first one's window. The stylebook is
    // a separate surface, so it gets a separate id - otherwise opening the theme
    // page while the client is running shows nothing at all, and opening the
    // client while the page is up does the same.
    m_gtk_app = Gtk::Application::create(g_stylebook ? "io.github.uowuo.abaddon.stylebook" : "io.github.uowuo.abaddon");
    Glib::set_application_name(APP_TITLE);

    // Every window and dialog inherits this unless it sets its own. Without it
    // GTK falls back to a themed stock icon - that is where the token dialog's
    // little globe came from, and a globe in the title strip of a private client
    // is the sort of detail that reads as unfinished. The bundle ships the art
    // beside the other resources; a source tree without it keeps the fallback.
    const auto window_icon = Platform::FindResourceFolder() + "/res/icon.png";
    if (util::IsFile(window_icon)) Gtk::Window::set_default_icon_from_file(window_icon);

    // The bundle ships share/icons/Adwaita, but nothing told GTK to use it. An
    // unset gtk-icon-theme-name falls back to hicolor, which on a Windows machine
    // has no icons in it at all, so every stock icon the client asks for came
    // back empty: the DM button's user glyph, the folder chevron, the mic and
    // deafen markers in the channel list, the composer's send glyph, and the
    // check on a checked menu item. They failed silently - a missing icon is a
    // blank space, not an error - and the only trace was one warning on stderr
    // the first time a menu opened.
    //
    // Setting it in etc/gtk-3.0/settings.ini is not enough: the icon theme is
    // resolved from a search path GTK builds out of the prefix it derives for
    // itself, and a folder that has been copied somewhere else is not on it. So
    // the theme is named and its directory appended, both from where the exe
    // actually is.
    const auto icons_dir = Platform::FindResourceFolder() + "/share/icons";
    if (util::IsFolder(icons_dir + "/Adwaita")) {
        Gtk::Settings::get_default()->set_property("gtk-icon-theme-name", Glib::ustring("Adwaita"));
        gtk_icon_theme_append_search_path(gtk_icon_theme_get_default(), icons_dir.c_str());

        // One icon the sheet and the client both ask for, used as a canary. A
        // theme that is named but not loadable looks exactly like a working one
        // until something asks for a glyph, and then the glyph is simply absent -
        // so this is the one place a missing icon theme can still say something.
        // has_icon is not enough to ask: it answers from the theme's index, so it
        // said yes while every SVG in the bundle was failing to decode for want
        // of a loaders.cache. Loading one proves the whole chain.
        GError *icon_error = nullptr;
        if (auto *pixbuf = gtk_icon_theme_load_icon(gtk_icon_theme_get_default(), "object-select-symbolic", 16, GTK_ICON_LOOKUP_FORCE_SIZE, &icon_error)) {
            g_object_unref(pixbuf);
        } else {
            spdlog::get("discord")->warn("icon theme '{}' cannot load object-select-symbolic: {} - "
                                         "stock icons will draw as blank space; check that "
                                         "lib/gdk-pixbuf-2.0/*/loaders.cache shipped",
                                         Gtk::Settings::get_default()->property_gtk_icon_theme_name().get_value().c_str(),
                                         icon_error != nullptr ? icon_error->message : "no error reported");
        }
        if (icon_error != nullptr) g_error_free(icon_error);
    }

#ifdef WITH_LIBHANDY
    m_gtk_app->signal_activate().connect([] {
        hdy_init();
    });
#endif

    m_css_provider = Gtk::CssProvider::create();

#ifdef _WIN32
    bool png_found = false;
    bool gif_found = false;
    for (const auto &fmt : Gdk::Pixbuf::get_formats()) {
        if (fmt.get_name() == "png")
            png_found = true;
        else if (fmt.get_name() == "gif")
            gif_found = true;
    }

    if (!png_found) {
        Gtk::MessageDialog dlg("The PNG pixbufloader wasn't detected. Abaddon may not work as a result.", false, Gtk::MESSAGE_ERROR, Gtk::BUTTONS_OK, true);
        dlg.set_position(Gtk::WIN_POS_CENTER);
        dlg.run();
    }

    if (!gif_found) {
        Gtk::MessageDialog dlg("The GIF pixbufloader wasn't detected. Animations may not display as a result.", false, Gtk::MESSAGE_ERROR, Gtk::BUTTONS_OK, true);
        dlg.set_position(Gtk::WIN_POS_CENTER);
        dlg.run();
    }
#endif

    m_main_window = std::make_unique<MainWindow>();
    m_main_window->set_title(APP_TITLE);
    m_main_window->set_position(Gtk::WIN_POS_CENTER);

#ifdef WITH_LIBHANDY
    gdk_event_handler_set(&MainEventHandler, m_main_window.get(), nullptr);
#endif

    // The stylebook is a page of widgets, not a client. Every complaint below is
    // a modal in front of the page - and a capture probe photographs whatever
    // window is in front, so "the emoji index is missing" would be saved as a
    // picture of the empty channel list and pass. The page needs none of it.
    if (!g_stylebook) {
        if (!m_settings.IsValid()) {
            // The file exists and was read, but GKeyFile rejected all of it. Rather
            // than dropping the reader into defaults with no explanation, name the
            // file and say what that means.
            ConfirmDialog::ShowMessage(*m_main_window, "Settings",
                                       "The settings file could not be read, so this session is using the built-in defaults. Nothing has been changed on disk.\n\n" + Platform::FindConfigFile());
        } else if (!m_settings.GetIgnoredLines().empty()) {
            // Repaired, not rejected: one unreadable line used to cost every setting
            // in the file. The rest was kept, and the reader is told which lines went.
            const auto &ignored = m_settings.GetIgnoredLines();
            std::string detail;
            for (const auto &line : ignored) {
                detail += "\n" + line;
            }

            // Counted, not templated: the commonest case by far is one stray line, and
            // "1 line(s)" reads like a placeholder nobody finished.
            const std::string count = ignored.size() == 1 ? "1 line" : std::to_string(ignored.size()) + " lines";
            ConfirmDialog::ShowMessage(*m_main_window, "Settings",
                                       "The settings file had " + count + " this build could not read, so " + (ignored.size() == 1 ? "it was" : "they were") + " ignored. Every other setting was kept." + detail);
        }

        if (!m_emojis.Load()) {
            ConfirmDialog::ShowMessage(*m_main_window, "Emoji", "The emoji file couldn't be loaded!");
        }

        if (!m_discord.IsStoreValid()) {
            ConfirmDialog::ShowMessage(*m_main_window, "Cache", "The Discord cache could not be created!");
            return 1;
        }

#ifdef WITH_VOICE
        if (!m_audio.OK()) {
            ConfirmDialog::ShowMessage(*m_main_window, "Audio", "The audio engine could not be initialized!");
        }
#endif
    }

#ifdef _WIN32
    if (m_settings.GetSettings().HideConsole) {
        ShowWindow(GetConsoleWindow(), SW_HIDE);
    }
#endif

    if (m_settings.GetSettings().FontScale > 0.0) {
        auto dpi = Gdk::Screen::get_default()->get_resolution();
        if (dpi < 0.0) dpi = 96.0;
        auto newdpi = dpi * 1024.0 * m_settings.GetSettings().FontScale;
        Gtk::Settings::get_default()->set_property("gtk-xft-dpi", newdpi);
    }

    ApplyMotionPreference();

    // The desktop setting can change while the client is open, and re-reading it
    // on focus is the cheapest way to notice without a timer: the user leaves to
    // turn motion off, comes back, and the next transition is already gone.
    m_main_window->signal_focus_in_event().connect([this](GdkEventFocus *) {
        ApplyMotionPreference();
        return false;
    });

    // store must be checked before this can be called
    m_main_window->UpdateComponents();

    // crashes for some stupid reason if i put it somewhere else
    SetupUserMenu();

    m_main_window->signal_action_connect().connect(sigc::mem_fun(*this, &Abaddon::ActionConnect));
    m_main_window->signal_action_disconnect().connect(sigc::mem_fun(*this, &Abaddon::ActionDisconnect));
    m_main_window->signal_action_set_token().connect(sigc::mem_fun(*this, &Abaddon::ActionSetToken));
    m_main_window->signal_action_login_qr().connect(sigc::mem_fun(*this, &Abaddon::ActionLoginQR));
    m_main_window->signal_action_reload_css().connect(sigc::mem_fun(*this, &Abaddon::ActionReloadCSS));
    m_main_window->signal_action_set_status().connect(sigc::mem_fun(*this, &Abaddon::ActionSetStatus));
    m_main_window->signal_action_quit().connect(sigc::mem_fun(*this, &Abaddon::ActionQuit));
    m_main_window->signal_action_add_recipient().connect(sigc::mem_fun(*this, &Abaddon::ActionAddRecipient));
    m_main_window->signal_action_view_pins().connect(sigc::mem_fun(*this, &Abaddon::ActionViewPins));
    m_main_window->signal_action_view_threads().connect(sigc::mem_fun(*this, &Abaddon::ActionViewThreads));

    m_main_window->GetChannelList()->signal_action_channel_item_select().connect(sigc::bind(sigc::mem_fun(*this, &Abaddon::ActionChannelOpened), true));
    m_main_window->GetChannelList()->signal_action_guild_leave().connect(sigc::mem_fun(*this, &Abaddon::ActionLeaveGuild));
    m_main_window->GetChannelList()->signal_action_guild_settings().connect(sigc::mem_fun(*this, &Abaddon::ActionGuildSettings));

#ifdef WITH_VOICE
    m_main_window->GetChannelList()->signal_action_join_voice_channel().connect(sigc::mem_fun(*this, &Abaddon::ActionJoinVoiceChannel));
    m_main_window->GetChannelList()->signal_action_disconnect_voice().connect(sigc::mem_fun(*this, &Abaddon::ActionDisconnectVoice));
#endif

    m_main_window->GetChatWindow()->signal_action_message_edit().connect(sigc::mem_fun(*this, &Abaddon::ActionChatEditMessage));
    m_main_window->GetChatWindow()->signal_action_chat_submit().connect(sigc::mem_fun(*this, &Abaddon::ActionChatInputSubmit));
    m_main_window->GetChatWindow()->signal_action_chat_load_history().connect(sigc::mem_fun(*this, &Abaddon::ActionChatLoadHistory));
    m_main_window->GetChatWindow()->signal_action_channel_click().connect(sigc::mem_fun(*this, &Abaddon::ActionChannelOpened));
    m_main_window->GetChatWindow()->signal_action_insert_mention().connect(sigc::mem_fun(*this, &Abaddon::ActionInsertMention));
    m_main_window->GetChatWindow()->signal_action_reaction_add().connect(sigc::mem_fun(*this, &Abaddon::ActionReactionAdd));
    m_main_window->GetChatWindow()->signal_action_reaction_remove().connect(sigc::mem_fun(*this, &Abaddon::ActionReactionRemove));

    ActionReloadCSS();
    AttachCSSMonitor();

    if (m_settings.GetSettings().HideToTray) {
        // The stock code asked the icon theme for "discord", and the bundled
        // Adwaita does not carry it, so the tray cell came up blank - a hidden
        // window with an invisible way back. The bundle ships a 64px PNG of the
        // app art beside the other resources. create_from_file hands back a
        // status icon even when the file is missing, so the existence check is
        // what decides, not a null return.
        const auto tray_png = Platform::FindResourceFolder() + "/res/icon.png";
        if (util::IsFile(tray_png)) {
            m_tray = Gtk::StatusIcon::create_from_file(tray_png);
        } else {
            m_tray = Gtk::StatusIcon::create("discord");
        }
        m_tray->set_tooltip_text("Abaddon");
        m_tray->signal_activate().connect(sigc::mem_fun(*this, &Abaddon::on_tray_click));
        m_tray->signal_popup_menu().connect(sigc::mem_fun(*this, &Abaddon::on_tray_popup_menu));
    }
    m_tray_menu = Gtk::make_managed<Gtk::Menu>();
    m_tray_exit = Gtk::make_managed<Gtk::MenuItem>("Quit", false);

    m_tray_exit->signal_activate().connect(sigc::mem_fun(*this, &Abaddon::on_tray_menu_click));

    m_tray_menu->append(*m_tray_exit);
    m_tray_menu->show_all();

    m_main_window->signal_hide().connect(sigc::mem_fun(*this, &Abaddon::on_window_hide));
    m_gtk_app->signal_shutdown().connect(sigc::mem_fun(*this, &Abaddon::OnShutdown), false);

    m_main_window->UpdateMenus();

    auto action_go_to_channel = Gio::SimpleAction::create("go-to-channel", Glib::VariantType("s"));
    action_go_to_channel->signal_activate().connect([this](const Glib::VariantBase &param) {
        const auto id_str = Glib::VariantBase::cast_dynamic<Glib::Variant<Glib::ustring>>(param);
        const Snowflake id = id_str.get();
        ActionChannelOpened(id, false);
    });
    m_gtk_app->add_action(action_go_to_channel);

    m_gtk_app->hold();
    if (g_stylebook) {
        m_stylebook_window = std::make_unique<StylebookWindow>();
        m_stylebook_window->show();
    } else {
        m_main_window->show();
    }

#if defined(__APPLE__)
    CFNotificationCenterAddObserver(CFNotificationCenterGetDistributedCenter(),
                                    NULL,
                                    macOSThemeChangedCallback,
                                    CFSTR("AppleInterfaceThemeChangedNotification"),
                                    NULL,
                                    CFNotificationSuspensionBehaviorCoalesce);

    macOSThemeChanged();
#endif

    // No scrape and no autoconnect in the stylebook: it is a page of widgets,
    // not a client, and a first run should not announce a connection it is not
    // going to make.
    if (!g_stylebook) RunFirstTimeDiscordStartup();

    // Gtk::Application::run(Window&) shows the window it is given, so the
    // stylebook has to be the one passed here - handing it the client would
    // put the empty state on top of the page.
    if (g_stylebook) return m_gtk_app->run(*m_stylebook_window);
    return m_gtk_app->run(*m_main_window);
}

void Abaddon::OnShutdown() {
    StopDiscord();
    m_settings.Close();
}

void Abaddon::LoadFromSettings() {
    std::string token = GetSettings().DiscordToken;
    if (!token.empty()) {
        m_discord_token = token;
        m_discord.UpdateToken(m_discord_token);
    }
}

void Abaddon::StartDiscord() {
    m_discord.Start();
    m_main_window->UpdateMenus();
}

void Abaddon::StopDiscord() {
    if (m_discord.IsStarted()) SaveState();
    m_discord_ready = false;
    m_discord.Stop();
    m_main_window->UpdateMenus();
    // Stop() closes the socket without going through DiscordOnDisconnect, so
    // nothing told the window the client is gone. A rejected token left the
    // empty column reading "Connecting to Discord" and the rail on screen for as
    // long as the process lived.
    m_main_window->UpdateComponents();
}

bool Abaddon::IsDiscordActive() const {
    return m_discord.IsStarted();
}

bool Abaddon::IsDiscordReady() const {
    return m_discord_ready;
}

std::string Abaddon::GetDiscordToken() const {
    return m_discord_token;
}

bool Abaddon::IsTokenRejected() const {
    return m_token_rejected;
}

DiscordClient &Abaddon::GetDiscordClient() {
    std::scoped_lock<std::mutex> guard(m_mutex);
    return m_discord;
}

const DiscordClient &Abaddon::GetDiscordClient() const {
    std::scoped_lock<std::mutex> guard(m_mutex);
    return m_discord;
}

void Abaddon::DiscordOnReady() {
    m_discord_ready = true;
    m_main_window->UpdateComponents();
    LoadState();
}

void Abaddon::DiscordOnMessageCreate(const Message &message) {
    m_main_window->UpdateChatNewMessage(message);
    m_notifications.CheckMessage(message);
}

void Abaddon::DiscordOnMessageDelete(Snowflake id, Snowflake channel_id) {
    m_main_window->UpdateChatMessageDeleted(id, channel_id);
}

void Abaddon::DiscordOnMessageUpdate(Snowflake id, Snowflake channel_id) {
    m_main_window->UpdateChatMessageUpdated(id, channel_id);
}

void Abaddon::DiscordOnGuildMemberListUpdate(Snowflake guild_id) {
    m_main_window->UpdateMembers();
}

void Abaddon::DiscordOnThreadMemberListUpdate(const ThreadMemberListUpdateData &data) {
    m_main_window->UpdateMembers();
}

void Abaddon::DiscordOnReactionAdd(Snowflake message_id, const Glib::ustring &param) {
    m_main_window->UpdateChatReactionAdd(message_id, param);
}

void Abaddon::DiscordOnReactionRemove(Snowflake message_id, const Glib::ustring &param) {
    m_main_window->UpdateChatReactionAdd(message_id, param);
}

// this will probably cause issues when actual applications are rolled out but that doesn't seem like it will happen for a while
void Abaddon::DiscordOnGuildJoinRequestCreate(const GuildJoinRequestCreateData &data) {
    if (data.Status == GuildApplicationStatus::STARTED) {
        ShowGuildVerificationGateDialog(data.GuildID);
    }
}

void Abaddon::DiscordOnMessageSent(const Message &data) {
    m_main_window->UpdateChatNewMessage(data);
}

void Abaddon::DiscordOnDisconnect(bool is_reconnecting, GatewayCloseCode close_code) {
    m_channels_history_loaded.clear();
    m_channels_history_loading.clear();
    m_channels_requested.clear();
    if (is_reconnecting) return;
    m_discord_ready = false;
    m_main_window->set_title(APP_TITLE);
    m_main_window->UpdateComponents();

    // UpdateComponents derives the rail and the empty column from IsStarted(), and
    // Stop() has not run at this point - it is deferred to a zero timeout below,
    // because this callback runs inside the client's own dispatch with its lock
    // held. So between the socket closing and the client being stopped, the window
    // showed a 200px Direct Messages rail and "Connecting to Discord" over a
    // connection that was already gone. Framed: 201px of rail behind the rejection
    // dialog, and the empty column read "Connecting" for as long as the dialog was
    // open. Told what is actually true instead, before any dialog is raised.
    // The empty column is drawn again when the client actually stops, and what it
    // says then has to match the dialog about to be dismissed: "Your token is
    // saved. Connect to load your conversations." over a Connect button, one line
    // under a modal saying the token was rejected, sends the reader straight back
    // into the same refusal. Set before the state is drawn so the first frame
    // behind the dialog is already the true one.
    m_token_rejected = close_code == GatewayCloseCode::AuthenticationFailed;

    m_main_window->ShowDisconnectedState();

    if (close_code == GatewayCloseCode::AuthenticationFailed) {
        ConfirmDialog::ShowMessage(*m_main_window, "Discord", "Discord rejected your token. Set a new one from the Discord menu.");

        // The socket closed, but the client still reports itself as started, and
        // every menu entry that could fix the token - Set Token, Login with QR,
        // Connect - is disabled while it does. That leaves Disconnect as the only
        // way out, and nothing on screen says so. Stopping after the message
        // closes puts the menu back in the state that can set a token.
        Glib::signal_timeout().connect_once([this]() {
            if (m_discord.IsStarted()) StopDiscord();
        }, 0);
    } else if (close_code != GatewayCloseCode::Normal) {
        ConfirmDialog::ShowMessage(*m_main_window, "Connection lost",
                                   "Lost connection with Discord's gateway. Try reconnecting (code " + std::to_string(static_cast<unsigned>(close_code)) + ").");
    }
}

void Abaddon::DiscordOnThreadUpdate(const ThreadUpdateData &data) {
    if (data.Thread.ID == m_main_window->GetChatActiveChannel()) {
        if (data.Thread.ThreadMetadata->IsArchived)
            m_main_window->GetChatWindow()->SetTopic("This thread is archived. Sending a message will unarchive it");
        else
            m_main_window->GetChatWindow()->SetTopic("");
    }
}

#ifdef WITH_VOICE
// Empty setting means the per-user folder, never the program folder, because the
// program folder is read-only for a normal user when Abaddon lives in Program
// Files.
static std::string RecordingDirectory() {
    const auto &configured = Abaddon::Get().GetSettings().RecordingsDir;
    if (!configured.empty()) return configured;

    return UserDataDirectory() + "/recordings";
}

void Abaddon::OnVoiceConnected() {
    m_audio.StartCaptureDevice();
    ApplyVoiceCaptureState();
    ShowVoiceWindow();

    if (GetSettings().RecordVoice) {
        const auto label = "voice-" + std::to_string(static_cast<uint64_t>(m_discord.GetVoiceChannelID()));
        m_audio.GetRecorder().Start(RecordingDirectory(), label);
    }
}

void Abaddon::OnVoiceDisconnected() {
    m_voice_muted = false;
    m_voice_deafened = false;
    m_audio.SetCapture(true);
    m_audio.SetPlayback(true);
    m_audio.GetRecorder().Stop();
    m_audio.StopCaptureDevice();
    m_audio.RemoveAllSSRCs();
    if (m_voice_window != nullptr) {
        m_voice_window->close();
    }
}

void Abaddon::ApplyVoiceCaptureState() {
    m_audio.SetCapture(!m_voice_muted && !m_voice_deafened);
}

void Abaddon::ShowVoiceWindow() {
    if (m_voice_window != nullptr) return;

    auto *wnd = new VoiceWindow(m_discord.GetVoiceChannelID());
    m_voice_window = wnd;

    wnd->signal_mute().connect([this](bool is_mute) {
        m_voice_muted = is_mute;
        m_discord.SetVoiceMuted(is_mute || m_voice_deafened);
        ApplyVoiceCaptureState();
    });

    wnd->signal_deafen().connect([this](bool is_deaf) {
        m_voice_deafened = is_deaf;
        // Deafen is mute plus silence, not silence alone. Playback was the only
        // half that was ever switched, so the microphone kept transmitting a room
        // the client claimed not to be in.
        m_discord.SetVoiceMuted(m_voice_muted || is_deaf);
        m_discord.SetVoiceDeafened(is_deaf);
        m_audio.SetPlayback(!is_deaf);
        ApplyVoiceCaptureState();
    });

    wnd->signal_mute_user_cs().connect([this](Snowflake id, bool is_mute) {
        if (const auto ssrc = m_discord.GetSSRCOfUser(id); ssrc.has_value()) {
            m_audio.SetMuteSSRC(*ssrc, is_mute);
        }
    });

    wnd->signal_user_volume_changed().connect([this](Snowflake id, double volume) {
        auto &vc = m_discord.GetVoiceClient();
        vc.SetUserVolume(id, volume);
    });

    wnd->set_position(Gtk::WIN_POS_CENTER);

    wnd->show();
    wnd->signal_hide().connect([this, wnd]() {
        m_voice_window = nullptr;
        delete wnd;
        delete m_user_menu;
        SetupUserMenu();
    });
}
#endif

SettingsManager::Settings &Abaddon::GetSettings() {
    return m_settings.GetSettings();
}

void Abaddon::SaveSettings() {
    m_settings.Close();
}

Glib::RefPtr<Gtk::CssProvider> Abaddon::GetStyleProvider() {
    return m_css_provider;
}

void Abaddon::ShowUserMenu(const GdkEvent *event, Snowflake id, Snowflake guild_id) {
    m_shown_user_menu_id = id;
    m_shown_user_menu_guild_id = guild_id;

    const auto guild = m_discord.GetGuild(guild_id);
    const auto me = m_discord.GetUserData().ID;
    const auto user = m_discord.GetMember(id, guild_id);

    for (const auto child : m_user_menu_roles_submenu->get_children())
        delete child;

    if (guild.has_value() && user.has_value()) {
        const auto roles = user->GetSortedRoles();
        m_user_menu_roles->set_visible(!roles.empty());
        for (const auto &role : roles) {
            auto *item = Gtk::manage(new Gtk::MenuItem(role.Name));
            if (role.Color != 0) {
                Gdk::RGBA color;
                color.set_red(((role.Color & 0xFF0000) >> 16) / 255.0);
                color.set_green(((role.Color & 0x00FF00) >> 8) / 255.0);
                color.set_blue(((role.Color & 0x0000FF) >> 0) / 255.0);
                color.set_alpha(1.0);
                item->override_color(color);
            }
            item->show();
            m_user_menu_roles_submenu->append(*item);
        }
    } else
        m_user_menu_roles->set_visible(false);

    if (me == id) {
        m_user_menu_ban->set_visible(false);
        m_user_menu_kick->set_visible(false);
        m_user_menu_open_dm->set_sensitive(false);
    } else {
        const bool has_kick = m_discord.HasGuildPermission(me, guild_id, Permission::KICK_MEMBERS);
        const bool has_ban = m_discord.HasGuildPermission(me, guild_id, Permission::BAN_MEMBERS);
        const bool can_manage = m_discord.CanManageMember(guild_id, me, id);

        m_user_menu_kick->set_visible(has_kick && can_manage);
        m_user_menu_ban->set_visible(has_ban && can_manage);
        m_user_menu_open_dm->set_sensitive(m_discord.FindDM(id).has_value());
    }

    m_user_menu_remove_recipient->hide();
    if (me != id) {
        const auto channel_id = m_main_window->GetChatActiveChannel();
        const auto channel = m_discord.GetChannel(channel_id);
        if (channel.has_value() && channel->Type == ChannelType::GROUP_DM && me == *channel->OwnerID)
            m_user_menu_remove_recipient->show();
    }

    m_user_menu->popup_at_pointer(event);
}

void Abaddon::RunFirstTimeDiscordStartup() {
    auto &settings = GetSettings();

    // Apply whatever the previous run cached. This is the normal path: no
    // network work, no dialog, and the window is usable the moment it is shown.
    const bool had_cache = !settings.Cookie.empty() && settings.BuildNumber > 0;
    if (!settings.Cookie.empty()) m_discord.SetCookie(settings.Cookie);
    if (settings.BuildNumber > 0) m_discord.SetBuildNumber(static_cast<std::uint32_t>(settings.BuildNumber));
    if (had_cache && settings.Autoconnect && !GetDiscordToken().empty()) ActionConnect();

    // Then refresh, quietly, in the background - the cookie rotates and the
    // build number moves every couple of weeks, and both are cheap to re-scrape.
    auto &fetch = GetStartupFetch();
    fetch.Result = std::make_shared<ConnectionInfo>();
    fetch.Future = std::make_shared<std::future<void>>();

    fetch.Dispatcher.connect([this, had_cache]() {
        auto &result = *GetStartupFetch().Result;
        auto &settings = GetSettings();

        const bool got_cookie = result.Cookie.has_value();
        const bool got_build = result.BuildNumber.has_value();

        if (got_cookie) {
            settings.Cookie = *result.Cookie;
            m_discord.SetCookie(settings.Cookie);
        }
        if (got_build) {
            settings.BuildNumber = static_cast<int>(*result.BuildNumber);
            m_discord.SetBuildNumber(*result.BuildNumber);
        }

        const bool complete = got_cookie && got_build;
        if (complete) {
            // Persist now rather than only on a clean exit: the point of the
            // cache is that the next launch does not repeat this.
            m_settings.Close();
            if (!had_cache && settings.Autoconnect && !GetDiscordToken().empty()) ActionConnect();
            return;
        }

        // A scrape that fails on a machine with a working cache is not news -
        // the cached values are still in force. A first run with nothing to fall
        // back on used to get a modal about it: "Discord's connection details
        // could not be fetched", one OK button, shown over the empty state
        // before the user had done anything at all. It was not actionable, it
        // described a condition the user could not change, and because the
        // scrape has been dead upstream for a long time it fired on every fresh
        // machine - the first thing a new install said was a complaint.
        //
        // The condition is worth recording, not worth interrupting for. It goes
        // to the log, and the flag still records that this machine has been here
        // so a later run can tell the difference.
        if (had_cache || settings.SetupWarned) return;

        settings.SetupWarned = true;
        m_settings.Close();
        spdlog::get("discord")->warn("connection details could not be fetched; connecting with the cached build number ({})",
                                     settings.BuildNumber);
    });

    *fetch.Future = std::async(std::launch::async, []() {
        auto &fetch = GetStartupFetch();
        *fetch.Result = FetchConnectionInfo();
        fetch.Dispatcher.emit();
    });
}

void Abaddon::ShowGuildVerificationGateDialog(Snowflake guild_id) {
    VerificationGateDialog dlg(*m_main_window, guild_id);
    if (dlg.run() == Gtk::RESPONSE_OK) {
        const auto cb = [this](DiscordError code) {
            if (code != DiscordError::NONE) {
                ConfirmDialog::ShowMessage(*m_main_window, "Verification", "Failed to accept the verification gate.");
            }
        };
        m_discord.AcceptVerificationGate(guild_id, dlg.GetVerificationGate(), cb);
    }
}

void Abaddon::CheckMessagesForMembers(const ChannelData &chan, const std::vector<Message> &msgs) {
    if (!chan.GuildID.has_value()) return;

    std::vector<Snowflake> unknown;
    std::transform(msgs.begin(), msgs.end(),
                   std::back_inserter(unknown),
                   [](const Message &msg) -> Snowflake {
                       return msg.Author.ID;
                   });

    const auto fetch = m_discord.FilterUnknownMembersFrom(*chan.GuildID, unknown.begin(), unknown.end());
    m_discord.RequestMembers(*chan.GuildID, fetch.begin(), fetch.end());
}

void Abaddon::SetupUserMenu() {
    m_user_menu = Gtk::manage(new Gtk::Menu);
    m_user_menu_insert_mention = Gtk::manage(new Gtk::MenuItem("Insert Mention"));
    m_user_menu_ban = Gtk::manage(new Gtk::MenuItem("Ban"));
    m_user_menu_kick = Gtk::manage(new Gtk::MenuItem("Kick"));
    m_user_menu_copy_id = Gtk::manage(new Gtk::MenuItem("Copy ID"));
    m_user_menu_open_dm = Gtk::manage(new Gtk::MenuItem("Go to DM"));
    m_user_menu_roles = Gtk::manage(new Gtk::MenuItem("Roles"));
    m_user_menu_info = Gtk::manage(new Gtk::MenuItem("View Profile"));
    m_user_menu_remove_recipient = Gtk::manage(new Gtk::MenuItem("Remove From Group"));
    m_user_menu_roles_submenu = Gtk::manage(new Gtk::Menu);
    m_user_menu_roles->set_submenu(*m_user_menu_roles_submenu);
    m_user_menu_insert_mention->signal_activate().connect(sigc::mem_fun(*this, &Abaddon::on_user_menu_insert_mention));
    m_user_menu_ban->signal_activate().connect(sigc::mem_fun(*this, &Abaddon::on_user_menu_ban));
    m_user_menu_kick->signal_activate().connect(sigc::mem_fun(*this, &Abaddon::on_user_menu_kick));
    m_user_menu_copy_id->signal_activate().connect(sigc::mem_fun(*this, &Abaddon::on_user_menu_copy_id));
    m_user_menu_open_dm->signal_activate().connect(sigc::mem_fun(*this, &Abaddon::on_user_menu_open_dm));
    m_user_menu_remove_recipient->signal_activate().connect(sigc::mem_fun(*this, &Abaddon::on_user_menu_remove_recipient));
    m_user_menu_info->signal_activate().connect([this]() {
        auto *window = new ProfileWindow(m_shown_user_menu_id);
        ManageHeapWindow(window);
        window->show();
    });

    m_user_menu_remove_recipient->override_color(Gdk::RGBA("#BE3C3D"));

    m_user_menu->append(*m_user_menu_info);
    m_user_menu->append(*m_user_menu_insert_mention);
    m_user_menu->append(*Gtk::manage(new Gtk::SeparatorMenuItem));
    m_user_menu->append(*m_user_menu_ban);
    m_user_menu->append(*m_user_menu_kick);
    m_user_menu->append(*Gtk::manage(new Gtk::SeparatorMenuItem));
    m_user_menu->append(*m_user_menu_open_dm);
    m_user_menu->append(*m_user_menu_roles);
    m_user_menu->append(*Gtk::manage(new Gtk::SeparatorMenuItem));
    m_user_menu->append(*m_user_menu_remove_recipient);
    m_user_menu->append(*Gtk::manage(new Gtk::SeparatorMenuItem));
    m_user_menu->append(*m_user_menu_copy_id);

    m_user_menu->show_all();
}

void Abaddon::SaveState() {
    if (!GetSettings().SaveState) return;

    AbaddonApplicationState state;
    state.ActiveChannel = m_main_window->GetChatActiveChannel();
    state.Expansion = m_main_window->GetChannelList()->GetExpansionState();
#ifdef WITH_LIBHANDY
    state.Tabs = m_main_window->GetChatWindow()->GetTabsState();
#endif

    const auto path = GetStateCachePath();
    if (!util::IsFolder(path)) {
        std::error_code ec;
        std::filesystem::create_directories(path, ec);
    }

    auto file_name = "/" + std::to_string(m_discord.GetUserData().ID) + ".json";
    auto *fp = std::fopen(GetStateCachePath(file_name).c_str(), "wb");
    if (fp == nullptr) return;
    const auto s = nlohmann::json(state).dump(4);
    std::fwrite(s.c_str(), 1, s.size(), fp);
    std::fclose(fp);
}

void Abaddon::LoadState() {
    if (!GetSettings().SaveState) {
        // call with empty data to purge the temporary table
        m_main_window->GetChannelList()->UseExpansionState({});
        return;
    }

    auto file_name = "/" + std::to_string(m_discord.GetUserData().ID) + ".json";
    const auto data = ReadWholeFile(GetStateCachePath(file_name));
    if (data.empty()) return;
    try {
        AbaddonApplicationState state = nlohmann::json::parse(data.begin(), data.end());
        m_main_window->GetChannelList()->UseExpansionState(state.Expansion);
#ifdef WITH_LIBHANDY
        m_main_window->GetChatWindow()->UseTabsState(state.Tabs);
#endif
        ActionChannelOpened(state.ActiveChannel, false);
    } catch (const std::exception &e) {
        printf("failed to load application state: %s\n", e.what());
    }
}

void Abaddon::AttachCSSMonitor() {
    const auto path = GetCSSPath("/" + GetSettings().MainCSS);
    const auto file = Gio::File::create_for_path(path);
    m_main_css_monitor = file->monitor_file();
    m_main_css_monitor->signal_changed().connect([this](const auto &file, const auto &other_file, Gio::FileMonitorEvent event) {
        // One save is not one event. An editor that writes atomically - a temp
        // file, then a rename over the original, which is what most of them do so
        // a crash cannot leave half a stylesheet on disk - produces a create, a
        // delete and a move. The stock handler reloaded on every one of them, so
        // the reload that landed between the delete and the rename found no file
        // and put "main.css could not be loaded" on screen for a save that then
        // succeeded, with the modal swallowing the good reload behind it. Framed
        // with a temp-write save on a clean run: one dialog, zero problems.
        //
        // Coalesced instead: the first event in a burst schedules one reload a
        // third of a second later, by which time the file has stopped moving.
        if (m_css_reload_pending) return;
        m_css_reload_pending = true;
        Glib::signal_timeout().connect_once([this]() {
            m_css_reload_pending = false;
            ActionReloadCSSFromMonitor();
        }, 300);
    });
}

void Abaddon::ManageHeapWindow(Gtk::Window *window) {
    window->signal_hide().connect([this, window]() {
        delete window;
        // for some reason if ShowUserMenu is called multiple times with events across windows
        // and one of the windows is closed, then it throws errors when the menu is opened again
        // i dont think this is my fault so this semi-hacky solution will have to do
        delete m_user_menu;
        SetupUserMenu();
    });
}

void Abaddon::on_user_menu_insert_mention() {
    ActionInsertMention(m_shown_user_menu_id);
}

void Abaddon::on_user_menu_ban() {
    ActionBanMember(m_shown_user_menu_id, m_shown_user_menu_guild_id);
}

void Abaddon::on_user_menu_kick() {
    ActionKickMember(m_shown_user_menu_id, m_shown_user_menu_guild_id);
}

void Abaddon::on_user_menu_copy_id() {
    Gtk::Clipboard::get()->set_text(std::to_string(m_shown_user_menu_id));
}

void Abaddon::on_user_menu_open_dm() {
    const auto existing = m_discord.FindDM(m_shown_user_menu_id);
    if (existing.has_value()) {
        ActionChannelOpened(*existing);
    }
}

void Abaddon::on_user_menu_remove_recipient() {
    m_discord.RemoveGroupDMRecipient(m_main_window->GetChatActiveChannel(), m_shown_user_menu_id);
}

std::string Abaddon::GetCSSPath() {
    const static auto path = Platform::FindResourceFolder() + "/css";
    return path;
}

std::string Abaddon::GetResPath() {
    const static auto path = Platform::FindResourceFolder() + "/res";
    return path;
}

std::string Abaddon::GetStateCachePath() {
    const static auto path = Platform::FindStateCacheFolder() + "/state";
    return path;
}

std::string Abaddon::GetCSSPath(const std::string &path) {
    return GetCSSPath() + path;
}

std::string Abaddon::GetResPath(const std::string &path) {
    return GetResPath() + path;
}

std::string Abaddon::GetStateCachePath(const std::string &path) {
    return GetStateCachePath() + path;
}

Glib::RefPtr<Gtk::Application> Abaddon::GetApp() {
    return m_gtk_app;
}

bool Abaddon::IsMainWindowActive() {
    return m_main_window->has_toplevel_focus();
}

Snowflake Abaddon::GetActiveChannelID() const noexcept {
    return m_main_window->GetChatActiveChannel();
}

void Abaddon::ActionConnect() {
    // A new attempt makes the last refusal stale: until this one answers, the
    // window is "Connecting", not "rejected".
    m_token_rejected = false;

    // A token is what a connection is made with. Without one, starting the
    // gateway is a guaranteed authentication failure followed by a modal, which
    // is a strange thing for the one button on an empty window to do.
    if (m_discord_token.empty()) {
        ActionSetToken();
        return;
    }

    if (!m_discord.IsStarted()) {
        // The gateway takes seconds to answer and gives nothing back until it
        // does. UpdateComponents reads the connection state and puts the
        // "Connecting" copy in the empty column.
        StartDiscord();
    }
    m_main_window->UpdateComponents();
}

void Abaddon::ActionDisconnect() {
    StopDiscord();
}

void Abaddon::ActionSetToken() {
    TokenDialog dlg(*m_main_window);
    auto response = dlg.run();
    if (response == Gtk::RESPONSE_OK) {
        m_discord_token = dlg.GetToken();
        m_discord.UpdateToken(m_discord_token);
        m_main_window->UpdateComponents();
        GetSettings().DiscordToken = m_discord_token;

        // A token exists to be used. Leaving the window saying "Not signed in -
        // Connect to Discord" right after someone typed one makes them hunt for
        // a second control to do the thing they just asked for. ActionConnect is
        // a no-op when the gateway is already up, so a token swap on a live
        // session still just stores it.
        ActionConnect();
    }
    m_main_window->UpdateMenus();
}

void Abaddon::ActionLoginQR() {
#ifdef WITH_QRLOGIN
    RemoteAuthDialog dlg(*m_main_window);
    auto response = dlg.run();
    // The dialog carries no OK button any more - it closes itself when the token
    // arrives - but a response can still be OK with nothing behind it if the
    // client stops between emitting the token and the dialog answering. An empty
    // token is a connection attempt that can only fail, so it is not taken.
    const auto token = dlg.GetToken();
    if (response == Gtk::RESPONSE_OK && !token.empty()) {
        m_discord_token = token;
        m_discord.UpdateToken(m_discord_token);
        m_main_window->UpdateComponents();
        GetSettings().DiscordToken = m_discord_token;
        ActionConnect();
    }
    m_main_window->UpdateMenus();
#endif
}

void Abaddon::ActionChannelOpened(Snowflake id, bool expand_to) {
    if (!id.IsValid()) {
        m_discord.SetReferringChannel(Snowflake::Invalid);
        return;
    }
    if (id == m_main_window->GetChatActiveChannel()) return;

    m_notifications.WithdrawChannel(id);

    m_main_window->GetChatWindow()->SetTopic("");

    const auto channel = m_discord.GetChannel(id);
    if (!channel.has_value()) {
        m_discord.SetReferringChannel(Snowflake::Invalid);
        m_main_window->UpdateChatActiveChannel(Snowflake::Invalid, false);
        m_main_window->UpdateChatWindowContents();
        return;
    }

    const bool can_access = channel->IsDM() || m_discord.HasChannelPermission(m_discord.GetUserData().ID, id, Permission::VIEW_CHANNEL);

    m_main_window->set_title(std::string(APP_TITLE) + " - " + channel->GetDisplayName());
    m_main_window->UpdateChatActiveChannel(id, expand_to);
    if (m_channels_requested.find(id) == m_channels_requested.end()) {
        // dont fire requests we know will fail
        if (can_access) {
            m_discord.FetchMessagesInChannel(id, [channel, this, id](const std::vector<Message> &msgs) {
                CheckMessagesForMembers(*channel, msgs);
                m_main_window->UpdateChatWindowContents();
                m_channels_requested.insert(id);
            });
        }
    } else {
        m_main_window->UpdateChatWindowContents();
    }

    if (can_access) {
        if (channel->IsThread()) {
            m_discord.SendThreadLazyLoad(id);
            if (channel->ThreadMetadata->IsArchived)
                m_main_window->GetChatWindow()->SetTopic("This thread is archived. Sending a message will unarchive it");
        } else if (channel->Type != ChannelType::DM && channel->Type != ChannelType::GROUP_DM && channel->GuildID.has_value()) {
            m_discord.SendLazyLoad(id);

            if (m_discord.IsVerificationRequired(*channel->GuildID))
                ShowGuildVerificationGateDialog(*channel->GuildID);
        }
    }

    m_main_window->UpdateMenus();
    m_discord.SetReferringChannel(id);
}

void Abaddon::ActionChatLoadHistory(Snowflake id) {
    if (m_channels_history_loaded.find(id) != m_channels_history_loaded.end())
        return;

    if (m_channels_history_loading.find(id) != m_channels_history_loading.end())
        return;

    Snowflake before_id = m_main_window->GetChatOldestListedMessage();
    auto msgs = m_discord.GetMessagesBefore(id, before_id);

    if (msgs.size() >= 50) {
        m_main_window->UpdateChatPrependHistory(msgs);
        return;
    }

    m_channels_history_loading.insert(id);

    m_discord.FetchMessagesInChannelBefore(id, before_id, [this, id](const std::vector<Message> &msgs) {
        m_channels_history_loading.erase(id);

        const auto channel = m_discord.GetChannel(id);
        if (channel.has_value())
            CheckMessagesForMembers(*channel, msgs);

        if (msgs.empty()) {
            m_channels_history_loaded.insert(id);
        } else {
            m_main_window->UpdateChatPrependHistory(msgs);
        }
    });
}

void Abaddon::ActionChatInputSubmit(ChatSubmitParams data) {
    if (data.Message.substr(0, 7) == "/shrug " || data.Message == "/shrug") {
        data.Message = data.Message.substr(6) + "\xC2\xAF\x5C\x5F\x28\xE3\x83\x84\x29\x5F\x2F\xC2\xAF"; // this is important
    }

    if (data.Message.substr(0, 8) == "@silent " || (data.Message.substr(0, 7) == "@silent" && !data.Attachments.empty())) {
        data.Silent = true;
        data.Message = data.Message.substr(7);
    }

    if (!m_discord.HasChannelPermission(m_discord.GetUserData().ID, data.ChannelID, Permission::VIEW_CHANNEL)) return;

    if (data.EditingID.IsValid()) {
        m_discord.EditMessage(data.ChannelID, data.EditingID, data.Message);
    } else {
        m_discord.SendChatMessage(data, NOOP_CALLBACK);
    }
}

void Abaddon::ActionChatEditMessage(Snowflake channel_id, Snowflake id) {
    m_main_window->EditMessage(id);
}

void Abaddon::ActionInsertMention(Snowflake id) {
    m_main_window->InsertChatInput("<@" + std::to_string(id) + ">");
}

void Abaddon::ActionLeaveGuild(Snowflake id) {
    ConfirmDialog dlg(*m_main_window);
    const auto guild = m_discord.GetGuild(id);
    if (guild.has_value())
        dlg.SetConfirmText("Are you sure you want to leave " + guild->Name + "?");
    auto response = dlg.run();
    if (response == Gtk::RESPONSE_OK)
        m_discord.LeaveGuild(id);
}

void Abaddon::ActionKickMember(Snowflake user_id, Snowflake guild_id) {
    ConfirmDialog dlg(*m_main_window);
    const auto user = m_discord.GetUser(user_id);
    if (user.has_value())
        dlg.SetConfirmText("Are you sure you want to kick " + user->GetUsername() + "?");
    auto response = dlg.run();
    if (response == Gtk::RESPONSE_OK)
        m_discord.KickUser(user_id, guild_id);
}

void Abaddon::ActionBanMember(Snowflake user_id, Snowflake guild_id) {
    ConfirmDialog dlg(*m_main_window);
    const auto user = m_discord.GetUser(user_id);
    if (user.has_value())
        dlg.SetConfirmText("Are you sure you want to ban " + user->GetUsername() + "?");
    auto response = dlg.run();
    if (response == Gtk::RESPONSE_OK)
        m_discord.BanUser(user_id, guild_id);
}

void Abaddon::ActionSetStatus() {
    SetStatusDialog dlg(*m_main_window);
    const auto response = dlg.run();
    if (response != Gtk::RESPONSE_OK || !m_discord.IsStarted()) return;
    const auto status = dlg.GetStatusType();
    const auto activity_type = dlg.GetActivityType();
    const auto activity_name = dlg.GetActivityName();
    if (activity_name.empty()) {
        m_discord.UpdateStatus(status, false);
    } else {
        ActivityData activity;
        activity.Name = activity_name;
        activity.Type = activity_type;
        m_discord.UpdateStatus(status, false, activity);
    }
}

void Abaddon::ActionReactionAdd(Snowflake id, const Glib::ustring &param) {
    m_discord.AddReaction(id, param);
}

void Abaddon::ActionReactionRemove(Snowflake id, const Glib::ustring &param) {
    m_discord.RemoveReaction(id, param);
}

void Abaddon::ActionGuildSettings(Snowflake id) {
    auto window = new GuildSettingsWindow(id);
    ManageHeapWindow(window);
    window->show();
}

void Abaddon::ActionAddRecipient(Snowflake channel_id) {
    FriendPickerDialog dlg(*m_main_window);
    auto response = dlg.run();
    if (response == Gtk::RESPONSE_OK) {
        auto user_id = dlg.GetUserID();
        m_discord.AddGroupDMRecipient(channel_id, user_id);
    }
}

void Abaddon::ActionViewPins(Snowflake channel_id) {
    const auto data = m_discord.GetChannel(channel_id);
    if (!data.has_value()) return;
    auto window = new PinnedWindow(*data);
    ManageHeapWindow(window);
    window->show();
}

void Abaddon::ActionViewThreads(Snowflake channel_id) {
    auto data = m_discord.GetChannel(channel_id);
    if (!data.has_value()) return;
    if (data->IsThread()) {
        data = m_discord.GetChannel(*data->ParentID);
        if (!data.has_value()) return;
    }
    auto window = new ThreadsWindow(*data);
    ManageHeapWindow(window);
    window->show();
}

#ifdef WITH_VOICE
void Abaddon::ActionJoinVoiceChannel(Snowflake channel_id) {
    m_discord.ConnectToVoice(channel_id);
}

void Abaddon::ActionDisconnectVoice() {
    m_discord.DisconnectFromVoice();
}
#endif

std::optional<Glib::ustring> Abaddon::ShowTextPrompt(const Glib::ustring &prompt, const Glib::ustring &title, const Glib::ustring &placeholder, Gtk::Window *window) {
    TextInputDialog dlg(prompt, title, placeholder, window != nullptr ? *window : *m_main_window);
    const auto code = dlg.run();
    if (code == Gtk::RESPONSE_OK)
        return dlg.GetInput();
    else
        return {};
}

bool Abaddon::ShowConfirm(const Glib::ustring &prompt, Gtk::Window *window) {
    ConfirmDialog dlg(window != nullptr ? *window : *m_main_window);
    dlg.SetConfirmText(prompt);
    return dlg.run() == Gtk::RESPONSE_OK;
}

// size:mtime, or empty when the file cannot be asked about. Only used to tell
// "the sheet was saved again" from "the monitor noticed its own read".
static std::string CSSStamp(const std::string &path) {
    std::error_code ec;
    const auto size = std::filesystem::file_size(path, ec);
    if (ec) return "";
    const auto mtime = std::filesystem::last_write_time(path, ec);
    if (ec) return "";
    return std::to_string(size) + ":" + std::to_string(mtime.time_since_epoch().count());
}

void Abaddon::ActionReloadCSSFromMonitor() {
    const auto path = GetCSSPath("/" + GetSettings().MainCSS);

    // A file event is not proof the sheet changed. Windows reports the reads the
    // reload itself performs, so the stock "reload on every event" turned one
    // saved typo into three failed loads, three log lines and - before the dialog
    // learned to count itself - a stack of modals. The stamp settles it: same
    // size, same mtime, nothing to do. A file event on a sheet that has not moved
    // is the monitor describing the last reload, not asking for another.
    const auto stamp = CSSStamp(path);
    if (!stamp.empty() && stamp == m_css_stamp) return;

    ActionReloadCSS();
}

void Abaddon::ActionReloadCSS() {
    const auto path = GetCSSPath("/" + GetSettings().MainCSS);
    // Recorded before the load, not after: a sheet that will not parse is still a
    // sheet that has been tried, and retrying the same bytes on the next file
    // event produces the same failure and another dialog. File > Reload CSS is
    // explicit and does not consult this, so a forced retry always works.
    m_css_stamp = CSSStamp(path);

    // Loaded into a throwaway provider and swapped in only if it is clean. The
    // stock order was remove-the-old-provider, then load, so every failure - a
    // file being saved by an editor, a typo, a sheet deleted by a theme switch -
    // left the window with no application stylesheet at all. Framed by deleting
    // css/main.css and hitting File > Reload CSS: the window lost the premium
    // layer and the dialog reporting the problem was itself drawn unstyled,
    // because the error had removed the sheet the error dialog uses.
    // Existence first: a file that is not there is the commonest failure by far
    // (a theme switch, a bundle update, someone tidying up) and the provider's
    // own words for it are an import error pointing at a path the reader already
    // knows. One sentence beats three lines of parser.
    if (!util::IsFile(path)) {
        ReportCSSFailure("No file at " + path);
        return;
    }

    auto provider = Gtk::CssProvider::create();

    // Every error, not only the first. The reload below is all-or-nothing, so one
    // unsupported property rejects the whole sheet - and when just the first is
    // reported, finding the rest costs one launch per property. Before this, a
    // single `line-height` in the base layer hid whatever came after it.
    std::vector<std::string> parse_errors;
    auto conn = provider->signal_parsing_error().connect(
        [&parse_errors](const Glib::RefPtr<const Gtk::CssSection> &section, const Glib::Error &error) {
            parse_errors.push_back(error.what());
        });

    try {
        provider->load_from_path(path);
    } catch (const Glib::Error &e) {
        parse_errors.push_back(e.what());
    }
    conn.disconnect();

    for (const auto &message : parse_errors) {
        spdlog::get("ui")->error("stylesheet {} parse error: {}", GetSettings().MainCSS, message);
    }

    if (!parse_errors.empty()) {
        std::string detail = parse_errors.front();
        if (parse_errors.size() > 1) {
            detail += " (and " + std::to_string(parse_errors.size() - 1) + " more, all of them in the log)";
        }
        ReportCSSFailure(detail);
        return;
    }

    Gtk::StyleContext::remove_provider_for_screen(Gdk::Screen::get_default(), m_css_provider);
    Gtk::StyleContext::add_provider_for_screen(Gdk::Screen::get_default(), provider, GTK_STYLE_PROVIDER_PRIORITY_APPLICATION);
    m_css_provider = provider;
    m_css_loaded = true;
}

void Abaddon::ReportCSSFailure(const std::string &detail) {
    const std::string name = GetSettings().MainCSS;
    const std::string tail = m_css_loaded
                                 ? "The window is still using the last stylesheet that loaded."
                                 : "The window has no application stylesheet, so it is drawn by the GTK theme alone.";

    // The parser's own words are the useful part for anyone editing a sheet, so
    // they are kept - under a sentence that says what happened to the window and
    // in the dialog every other failure in the client uses.
    spdlog::get("ui")->error("stylesheet {} not applied: {}", name, detail);

    // One dialog at a time. ShowMessage runs a nested main loop, so a file event
    // arriving while it is up reloads inside that loop, fails again, and opens a
    // second dialog on top of the first - framed with a broken sheet saved while
    // the first dialog was open: three visible windows, two of them identical.
    // Later failures are still logged; the reader is already being told.
    if (m_css_reporting) return;

    // Nothing on screen yet means this is the startup load, which runs before the
    // window is shown. A modal there arrives parentless in the top-left corner of
    // the desktop, ahead of the window it is about, and blocks the window from
    // ever appearing until it is dismissed - framed by pointing `css` at a sheet
    // that does not exist: one "Stylesheet" box at 78,78 over a desktop with no
    // Abaddon behind it. The log line still records it, and File > Reload CSS
    // reports interactively once the window is up.
    if (!m_main_window->get_visible()) return;

    m_css_reporting = true;
    ConfirmDialog::ShowMessage(*m_main_window, "Stylesheet",
                               name + " could not be loaded, so it was not applied. " + tail + "\n\n" + detail);
    m_css_reporting = false;
}

// Same path as the tray's Quit: Application::quit() runs signal_shutdown, so
// settings, geometry and the discord session all go through OnShutdown as they
// do when the window is closed normally.
void Abaddon::ActionQuit() {
    m_gtk_app->quit();
}

ImageManager &Abaddon::GetImageManager() {
    return m_img_mgr;
}
EmojiResource &Abaddon::GetEmojis() {
    return m_emojis;
}

#ifdef WITH_VOICE
AudioManager &Abaddon::GetAudio() {
    return m_audio;
}
#endif

void Abaddon::on_tray_click() {
    m_main_window->set_visible(!m_main_window->is_visible());
}

void Abaddon::on_tray_menu_click() {
    m_gtk_app->quit();
}

void Abaddon::on_tray_popup_menu(int button, int activate_time) {
    m_tray->popup_menu_at_position(*m_tray_menu, button, activate_time);
}

void Abaddon::on_window_hide() {
    if (!m_settings.GetSettings().HideToTray) {
        m_gtk_app->quit();
    }
}

int main(int argc, char **argv) {
    bool print_motion = false;
    for (int i = 1; i < argc; i++) {
        const std::string arg = argv[i];
        if (arg == "--stylebook") g_stylebook = true;
        else if (arg == "--print-motion") print_motion = true;
        else if (arg.rfind("--state=", 0) == 0) g_state_probe = arg.substr(8);
    }

    if (std::getenv("ABADDON_NO_FC") == nullptr) {
        Platform::SetupFonts();
    }

    // windows doesnt have langinfo.h so some localization falls back to translation strings
    // i dont like the default translation so this lets us use strftime

#ifdef _WIN32
    char *systemLocale = std::setlocale(LC_ALL, "");
    try {
        if (systemLocale != nullptr) {
            std::locale::global(std::locale(systemLocale));
        }
    } catch (...) {
        try {
            std::locale::global(std::locale::classic());
            if (systemLocale != nullptr) {
                std::setlocale(LC_ALL, systemLocale);
            }
        } catch (...) {}
    }
#endif

#if defined(_WIN32) && defined(_MSC_VER)
    TCHAR buf[2] { 0 };
    GetEnvironmentVariableA("GTK_CSD", buf, sizeof(buf));
    if (buf[0] != '1')
        SetEnvironmentVariableA("GTK_CSD", "0");
#endif

    spdlog::cfg::load_env_levels();
    auto log_ui = spdlog::stdout_color_mt("ui");
    auto log_audio = spdlog::stdout_color_mt("audio");
    auto log_voice = spdlog::stdout_color_mt("voice");
    auto log_discord = spdlog::stdout_color_mt("discord");
    auto log_ra = spdlog::stdout_color_mt("remote-auth");

    // A headless read of what the settings loader decided about motion. It runs
    // before the instance claim and before GTK, so it can be executed while the
    // client is open, needs no display, and never competes for the settings file.
    //
    // It also takes the same write path a normal exit takes - Close() - so the
    // statement "a launch changes nothing" is measured on the real exit code
    // rather than asserted about it. With no setting edited, Close() returns
    // without saving, and the caller compares the file's hash either side.
    //
    // The file may carry no token: this is a settings instrument, and a file
    // with a token is a file the keychain path is allowed to rewrite.
    // The probe flag names a state, and a state only exists on the stylebook
    // surface. A client asked to show "loading" without connecting would be
    // showing a picture of the thing rather than the thing.
    if (!g_state_probe.empty() && !g_stylebook) {
        std::fprintf(stderr, "--state= needs --stylebook\n");
        return 2;
    }

    if (print_motion) {
        SettingsManager settings(Platform::FindConfigFile());
        const int mode = settings.GetSettings().MotionMode;
        const char *name = mode == SettingsManager::MotionOn ? "on"
            : mode == SettingsManager::MotionOff ? "off" : "follow";
        std::fprintf(stdout, "motion=%s\nresolved=%s\n", name, settings.ResolveMotion() ? "on" : "off");
        settings.Close();
        return 0;
    }

    // Taken before anything on disk is opened, so the copy that loses it never
    // touches the settings file, the cache or the recordings folder the winner is
    // using. Nothing is said with a dialog: the user asked for their client, and
    // the answer is the client, already open.
    //
    // The stylebook claims a name of its own. It is a developer surface: it opens
    // without a Discord connection, writes nothing, and reads nothing the client
    // holds open, so the only thing sharing the client's claim achieved was that
    // looking at the theme required closing the client. It also does not raise the
    // existing window, because the window an unclaimed stylebook would raise is
    // whichever abaddon.exe window comes first - the client.
    const wchar_t *instance_claim = g_stylebook
        ? L"Local\\abaddon-stylebook-single-instance"
        : L"Local\\abaddon-single-instance";
    if (!Platform::ClaimSingleInstance(instance_claim)) {
        log_ui->info("abaddon is already running, raising that copy instead of starting a second one");
        if (!g_stylebook && !Platform::ActivateExistingInstance()) {
            log_ui->warn("could not find the running copy's window to raise");
        }
        return 0;
    }

    Gtk::Main::init_gtkmm_internals(); // why???
    return Abaddon::Get().StartGTK();
}
