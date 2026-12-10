#pragma once
#include "components/channellist/channellist.hpp"
#include "components/chatwindow.hpp"
#include "components/memberlist.hpp"
#include "components/friendslist.hpp"
#include "components/voiceinfobox.hpp"
#include <gtkmm/window.h>
#include <gtkmm/stack.h>
#include <gtkmm/menubar.h>
#include <gtkmm/checkmenuitem.h>
#include <gtkmm/headerbar.h>
#include <gtkmm/overlay.h>
#include <gtkmm/eventbox.h>
#include <gdkmm/cursor.h>
#include <gdkmm/display.h>

class MainWindow : public Gtk::Window {
public:
    MainWindow();

    void UpdateComponents();

    // The window's picture of the connection, stated outright instead of derived.
    // See Abaddon::DiscordOnDisconnect: the socket has closed but the client has
    // not been stopped yet, so IsDiscordActive() still reads true and
    // UpdateComponents would put the rail and the "Connecting" copy back up over
    // a connection that no longer exists.
    void ShowDisconnectedState();

    void UpdateMembers();
    void UpdateChannelListing();
    void UpdateChatWindowContents();
    void UpdateChatActiveChannel(Snowflake id, bool expand_to);
    Snowflake GetChatActiveChannel() const;
    void UpdateChatNewMessage(const Message &data);
    void UpdateChatMessageDeleted(Snowflake id, Snowflake channel_id);
    void UpdateChatMessageUpdated(Snowflake id, Snowflake channel_id);
    void UpdateChatPrependHistory(const std::vector<Message> &msgs);
    void InsertChatInput(const std::string &text);
    Snowflake GetChatOldestListedMessage();
    void UpdateChatReactionAdd(Snowflake id, const Glib::ustring &param);
    void UpdateChatReactionRemove(Snowflake id, const Glib::ustring &param);
    void UpdateMenus();
    void ToggleMenuVisibility();
    void EditMessage(Snowflake message_id);

#ifdef WITH_LIBHANDY
    void GoBack();
    void GoForward();
    void GoToPreviousTab();
    void GoToNextTab();
    void GoToTab(int idx);
#endif

    ChannelList *GetChannelList();
    ChatWindow *GetChatWindow();
    MemberList *GetMemberList();

private:
    void SetupMenu();
    void SetupDND();

    // The member column is only meaningful while a channel is open; with none,
    // it is a hairline and 150px of nothing next to the empty-state text. The
    // View > Members preference is kept in the menu item, so this consults it
    // rather than overriding it.
    void UpdateMembersPaneVisibility();
    void UpdateChannelPaneVisibility();

    // Window geometry. Saved 700ms after the last move or resize and again on the
    // way out, because a window that forgets where it was every launch is a
    // window that has to be dragged back every launch.
    void RestoreGeometry();
    void ScheduleGeometrySave();
    bool SaveGeometry();
    void TrackWindowPosition();
    sigc::connection m_geometry_timer;
    int m_geometry_width = 0;
    int m_geometry_height = 0;
    // -1 means never placed: no saved spot, or the saved one had no monitor under
    // it. Out-of-range means "let the window manager choose", which is also what
    // the setting's own default asks for.
    int m_geometry_x = -1;
    int m_geometry_y = -1;
    bool m_geometry_position_pending = false;
    bool m_geometry_maximized = false;

    // A decorated GTK3 window has no pixels to grab on Windows: GTK derives the
    // resize border from the shadow width of the decoration node, and this theme
    // paints no shadow (it draws its own 1px border instead), so the border is
    // zero pixels wide and every edge drag lands on the content. Six thin event
    // boxes laid over the content call begin_resize_drag, and the header bar
    // hit-tests its own top edge, which is the same call GTK makes from its own
    // border hit-test.
    void SetupResizeBorders();
    void AddResizeBorder(Gtk::Overlay &overlay, Gdk::WindowEdge edge, Gtk::Align halign, Gtk::Align valign, int width, int height);
    Gtk::Overlay m_root_overlay;
    Gtk::EventBox m_resize_borders[6];
    int m_resize_border_count = 0;

    void HandleDroppedURIs(const Gtk::SelectionData &selection);

    Gtk::Box m_main_box;
    Gtk::Box m_content_box;
    Gtk::Paned m_chan_content_paned;
    Gtk::Paned m_content_members_paned;

    ChannelList m_channel_list;
    ChatWindow m_chat;
    MemberList m_members;
    FriendsList m_friends;

#ifdef WITH_VOICE
    VoiceInfoBox m_voice_info;
#endif

    Gtk::Box m_left_pane;

    Gtk::Stack m_content_stack;

    Glib::RefPtr<Gtk::AccelGroup> m_accels;

    Gtk::HeaderBar m_header_bar;
    Gtk::MenuBar m_menu_bar;
    Gtk::MenuItem m_menu_discord;
    Gtk::Menu m_menu_discord_sub;
    Gtk::MenuItem m_menu_discord_connect;
    Gtk::MenuItem m_menu_discord_disconnect;
    Gtk::SeparatorMenuItem m_menu_discord_sep_session;
    Gtk::MenuItem m_menu_discord_set_token;
    Gtk::MenuItem m_menu_discord_login_qr;
    Gtk::MenuItem m_menu_discord_set_status;
    Gtk::MenuItem m_menu_discord_add_recipient; // move me somewhere else some day
    Gtk::SeparatorMenuItem m_menu_discord_sep_status;
    Gtk::SeparatorMenuItem m_menu_discord_sep_ghost;
    Gtk::CheckMenuItem m_menu_discord_ghost_mode;
    void OnDiscordSubmenuPopup();

    Gtk::MenuItem m_menu_file;
    Gtk::Menu m_menu_file_sub;
    Gtk::MenuItem m_menu_file_reload_css;
    Gtk::MenuItem m_menu_file_clear_cache;
    Gtk::SeparatorMenuItem m_menu_file_sep_quit;
    Gtk::MenuItem m_menu_file_quit;

    Gtk::MenuItem m_menu_view;
    Gtk::Menu m_menu_view_sub;
    Gtk::MenuItem m_menu_view_friends;
    Gtk::MenuItem m_menu_view_pins;
    Gtk::MenuItem m_menu_view_threads;
    Gtk::MenuItem m_menu_view_mark_guild_as_read;
    Gtk::SeparatorMenuItem m_menu_view_sep_places;
    Gtk::CheckMenuItem m_menu_view_channels;
    Gtk::CheckMenuItem m_menu_view_members;
    Gtk::SeparatorMenuItem m_menu_view_sep_history;
#ifdef WITH_LIBHANDY
    Gtk::MenuItem m_menu_view_go_back;
    Gtk::MenuItem m_menu_view_go_forward;
#endif

    void OnViewSubmenuPopup();

public:
    typedef sigc::signal<void> type_signal_action_connect;
    typedef sigc::signal<void> type_signal_action_disconnect;
    typedef sigc::signal<void> type_signal_action_set_token;
    typedef sigc::signal<void> type_signal_action_login_qr;
    typedef sigc::signal<void> type_signal_action_reload_css;
    typedef sigc::signal<void> type_signal_action_set_status;
    typedef sigc::signal<void> type_signal_action_quit;
    // this should probably be removed
    typedef sigc::signal<void, Snowflake> type_signal_action_add_recipient; // channel id
    typedef sigc::signal<void, Snowflake> type_signal_action_view_pins;     // channel id
    typedef sigc::signal<void, Snowflake> type_signal_action_view_threads;  // channel id

    type_signal_action_connect signal_action_connect();
    type_signal_action_disconnect signal_action_disconnect();
    type_signal_action_set_token signal_action_set_token();
    type_signal_action_login_qr signal_action_login_qr();
    type_signal_action_reload_css signal_action_reload_css();
    type_signal_action_set_status signal_action_set_status();
    type_signal_action_quit signal_action_quit();
    type_signal_action_add_recipient signal_action_add_recipient();
    type_signal_action_view_pins signal_action_view_pins();
    type_signal_action_view_threads signal_action_view_threads();

private:
    type_signal_action_connect m_signal_action_connect;
    type_signal_action_disconnect m_signal_action_disconnect;
    type_signal_action_set_token m_signal_action_set_token;
    type_signal_action_login_qr m_signal_action_login_qr;
    type_signal_action_reload_css m_signal_action_reload_css;
    type_signal_action_set_status m_signal_action_set_status;
    type_signal_action_quit m_signal_action_quit;
    type_signal_action_add_recipient m_signal_action_add_recipient;
    type_signal_action_view_pins m_signal_action_view_pins;
    type_signal_action_view_threads m_signal_action_view_threads;
};
