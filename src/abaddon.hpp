#pragma once
#include <memory>
#include <mutex>
#include <string>
#include <unordered_set>
#include <gtkmm/application.h>
#include <gtkmm/cssprovider.h>
#include <gtkmm/statusicon.h>
#include "discord/discord.hpp"
#include "windows/mainwindow.hpp"
#include "windows/stylebook.hpp"
#include "settings.hpp"
#include "imgmanager.hpp"
#include "emojis.hpp"
#include "notifications/notifications.hpp"
#include "audio/manager.hpp"

#define APP_TITLE "Abaddon"

// --stylebook opens the theme page instead of the client. It is a developer
// surface: the application is a Discord client, so without a token there is one
// empty state and no way to look at a channel row or a message.
extern bool g_stylebook;

// --state=list:kind puts one pane state on screen by itself, which is what the
// capture probe photographs. Only meaningful with --stylebook: a client that
// skipped the connection to show a connection state would be lying.
extern std::string g_state_probe;

class AudioManager;

class Abaddon {
private:
    Abaddon();

public:
    static Abaddon &Get();

    Abaddon(const Abaddon &) = delete;
    Abaddon &operator=(const Abaddon &) = delete;
    Abaddon(Abaddon &&) = delete;
    Abaddon &operator=(Abaddon &&) = delete;

    int StartGTK();
    void OnShutdown();

    // Pushes the resolved motion answer (Follow/On/Off, Follow read from the
    // desktop) into GTK's own switch, which is what GTK's transitions and the
    // sheet's transition-duration both obey. Idempotent and cheap: called once
    // at startup and again whenever the window is focused, because a user who
    // flips the system setting expects the next look at the client to match.
    void ApplyMotionPreference();

    void StartDiscord();
    void StopDiscord();

    void LoadFromSettings();

    void ActionConnect();
    void ActionDisconnect();
    void ActionSetToken();
    void ActionLoginQR();
    void ActionJoinGuildDialog();
    void ActionChannelOpened(Snowflake id, bool expand_to = true);
    void ActionChatInputSubmit(ChatSubmitParams data);
    void ActionChatLoadHistory(Snowflake id);
    void ActionChatEditMessage(Snowflake channel_id, Snowflake id);
    void ActionInsertMention(Snowflake id);
    void ActionLeaveGuild(Snowflake id);
    void ActionKickMember(Snowflake user_id, Snowflake guild_id);
    void ActionBanMember(Snowflake user_id, Snowflake guild_id);
    void ActionSetStatus();
    void ActionReactionAdd(Snowflake id, const Glib::ustring &param);
    void ActionReactionRemove(Snowflake id, const Glib::ustring &param);
    void ActionGuildSettings(Snowflake id);
    void ActionAddRecipient(Snowflake channel_id);
    void ActionViewPins(Snowflake channel_id);
    void ActionViewThreads(Snowflake channel_id);

#ifdef WITH_VOICE
    void ActionJoinVoiceChannel(Snowflake channel_id);
    void ActionDisconnectVoice();
#endif

    std::optional<Glib::ustring> ShowTextPrompt(const Glib::ustring &prompt, const Glib::ustring &title, const Glib::ustring &placeholder = "", Gtk::Window *window = nullptr);
    bool ShowConfirm(const Glib::ustring &prompt, Gtk::Window *window = nullptr);

    void ActionReloadCSS();
    // Called by the file monitor. Reloads only when the sheet has actually moved,
    // because the monitor also reports the reads a reload performs.
    void ActionReloadCSSFromMonitor();
    // One place for both failure shapes - a file that will not open and a file
    // that will not parse - because they used to arrive as two different things:
    // an unstyled stock message box titled "css failed parsing (...)" from the
    // parser's own signal, and a dialog from the catch below it.
    void ReportCSSFailure(const std::string &detail);
    void ActionQuit();

    ImageManager &GetImageManager();
    EmojiResource &GetEmojis();

#ifdef WITH_VOICE
    AudioManager &GetAudio();
#endif

    std::string GetDiscordToken() const;
    // True when the last connection attempt ended with Discord refusing the
    // token. The window behind the rejection dialog needs it: "your token is
    // saved, connect" is the opposite of what the dialog just said.
    bool IsTokenRejected() const;
    bool IsDiscordActive() const;
    bool IsDiscordReady() const;

    DiscordClient &GetDiscordClient();
    const DiscordClient &GetDiscordClient() const;
    void DiscordOnReady();
    void DiscordOnMessageCreate(const Message &message);
    void DiscordOnMessageDelete(Snowflake id, Snowflake channel_id);
    void DiscordOnMessageUpdate(Snowflake id, Snowflake channel_id);
    void DiscordOnGuildMemberListUpdate(Snowflake guild_id);
    void DiscordOnThreadMemberListUpdate(const ThreadMemberListUpdateData &data);
    void DiscordOnReactionAdd(Snowflake message_id, const Glib::ustring &param);
    void DiscordOnReactionRemove(Snowflake message_id, const Glib::ustring &param);
    void DiscordOnGuildJoinRequestCreate(const GuildJoinRequestCreateData &data);
    void DiscordOnMessageSent(const Message &data);
    void DiscordOnDisconnect(bool is_reconnecting, GatewayCloseCode close_code);
    void DiscordOnThreadUpdate(const ThreadUpdateData &data);

#ifdef WITH_VOICE
    void OnVoiceConnected();
    void OnVoiceDisconnected();

    void ShowVoiceWindow();
    // Deafen implies mute, so the capture device has to stay closed while either
    // switch is on and reopen only when both are off.
    void ApplyVoiceCaptureState();
#endif

    SettingsManager::Settings &GetSettings();

    // Writes every setting that differs from what was read, right now. The
    // normal path is a Close() on the way out; this exists for the handful of
    // values that are worth keeping even if the process does not get a clean
    // exit - the cached Discord details and the window geometry.
    void SaveSettings();

    Glib::RefPtr<Gtk::CssProvider> GetStyleProvider();

    void ShowUserMenu(const GdkEvent *event, Snowflake id, Snowflake guild_id);

    void ManageHeapWindow(Gtk::Window *window);

    static std::string GetCSSPath();
    static std::string GetResPath();
    static std::string GetStateCachePath();
    static std::string GetCSSPath(const std::string &path);
    static std::string GetResPath(const std::string &path);
    static std::string GetStateCachePath(const std::string &path);

    [[nodiscard]] Glib::RefPtr<Gtk::Application> GetApp();
    [[nodiscard]] bool IsMainWindowActive();
    [[nodiscard]] Snowflake GetActiveChannelID() const noexcept;

protected:
    void RunFirstTimeDiscordStartup();

    void ShowGuildVerificationGateDialog(Snowflake guild_id);

    void CheckMessagesForMembers(const ChannelData &chan, const std::vector<Message> &msgs);

    void SetupUserMenu();
    void SaveState();
    void LoadState();

    void AttachCSSMonitor();
    Glib::RefPtr<Gio::FileMonitor> m_main_css_monitor;

    Snowflake m_shown_user_menu_id;
    Snowflake m_shown_user_menu_guild_id;

    Gtk::Menu *m_user_menu;
    Gtk::MenuItem *m_user_menu_info;
    Gtk::MenuItem *m_user_menu_insert_mention;
    Gtk::MenuItem *m_user_menu_ban;
    Gtk::MenuItem *m_user_menu_kick;
    Gtk::MenuItem *m_user_menu_copy_id;
    Gtk::MenuItem *m_user_menu_open_dm;
    Gtk::MenuItem *m_user_menu_roles;
    Gtk::MenuItem *m_user_menu_remove_recipient;
    Gtk::Menu *m_user_menu_roles_submenu;
    Gtk::Menu *m_tray_menu;
    Gtk::MenuItem *m_tray_exit;

    void on_user_menu_insert_mention();
    void on_user_menu_ban();
    void on_user_menu_kick();
    void on_user_menu_copy_id();
    void on_user_menu_open_dm();
    void on_user_menu_remove_recipient();
    void on_tray_click();
    void on_tray_popup_menu(int button, int activate_time);
    void on_tray_menu_click();
    void on_window_hide();

private:
    SettingsManager m_settings;

    DiscordClient m_discord;
    std::string m_discord_token;
    // Set by the gateway close handler when the close code is AuthenticationFailed,
    // cleared by the next connect attempt or the next accepted token. In memory
    // only: a rejection is about the attempt, not about the file on disk.
    bool m_token_rejected = false;
    // Set when Discord has accepted the identify, not when the socket opens: the
    // gateway HELLO arrives before the token is checked, so a rejected token
    // would otherwise count as connected for the second before the close.
    bool m_discord_ready = false;

    std::unordered_set<Snowflake> m_channels_requested;
    std::unordered_set<Snowflake> m_channels_history_loaded;
    std::unordered_set<Snowflake> m_channels_history_loading;

    ImageManager m_img_mgr;
    EmojiResource m_emojis;

#ifdef WITH_VOICE
    AudioManager m_audio;
    Gtk::Window *m_voice_window = nullptr;
    // Held here rather than read back off the voice window, which is rebuilt on
    // every connect and starts at zero.
    bool m_voice_muted = false;
    bool m_voice_deafened = false;
#endif

    mutable std::mutex m_mutex;
    Glib::RefPtr<Gtk::Application> m_gtk_app;
    Glib::RefPtr<Gtk::CssProvider> m_css_provider;
    // Whether anything has ever loaded successfully, so a failure can say whether
    // the window is still wearing the previous sheet or nothing at all.
    bool m_css_loaded = false;
    // True between a file event and the reload it schedules. One save is not one
    // event, and reloading on each of them is how a successful save produced an
    // error dialog.
    bool m_css_reload_pending = false;
    // True while the stylesheet failure dialog is up, so a second failure cannot
    // stack another dialog on top of it.
    bool m_css_reporting = false;
    // size:mtime of the sheet the last attempt was made against.
    std::string m_css_stamp;
    Glib::RefPtr<Gtk::StatusIcon> m_tray;
    std::unique_ptr<MainWindow> m_main_window; // wah wah cant create a gtkstylecontext fuck you
    std::unique_ptr<StylebookWindow> m_stylebook_window;

    Notifications m_notifications;
};
