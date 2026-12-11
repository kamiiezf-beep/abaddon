#include "mainwindow.hpp"

#include "abaddon.hpp"
#include "dialogs/confirm.hpp"
#include "platform.hpp"
#include "util.hpp"

#include <algorithm>
#include <glibmm/main.h>
#include <spdlog/spdlog.h>

namespace {

// Whether a hand can reach a window whose top-left corner is at (x, y): the
// title strip has to land on a monitor, not just a pixel of corner. A window
// saved one click from the right edge is as lost as one saved off the desktop,
// and unplugging a monitor must not open the client somewhere unreachable.
bool PointIsReachable(int x, int y) {
    constexpr int kReachX = 80;
    constexpr int kReachY = 24;
    auto screen = Gdk::Screen::get_default();
    if (!screen) return false;
    for (int i = 0; i < screen->get_n_monitors(); i++) {
        Gdk::Rectangle rect;
        screen->get_monitor_geometry(i, rect);
        if (x + kReachX >= rect.get_x() && x + kReachX < rect.get_x() + rect.get_width() &&
            y + kReachY >= rect.get_y() && y + kReachY < rect.get_y() + rect.get_height()) {
            return true;
        }
    }
    return false;
}

// The smallest window the three-pane layout is designed to survive. Named here in
// content pixels - the title strip is added on top of this - and referenced by
// REQ-LAYOUT-1, step 7's geometry dump and the layout suite.
constexpr int k_min_width = 520;
constexpr int k_min_height = 400;

} // namespace

MainWindow::MainWindow()
    : m_main_box(Gtk::ORIENTATION_VERTICAL)
    , m_content_box(Gtk::ORIENTATION_HORIZONTAL)
    , m_chan_content_paned(Gtk::ORIENTATION_HORIZONTAL)
    , m_content_members_paned(Gtk::ORIENTATION_HORIZONTAL)
    , m_left_pane(Gtk::ORIENTATION_VERTICAL)
    , m_accels(Gtk::AccelGroup::create()) {
    // Content pixels, like [gui] window_width/window_height: the title strip is
    // added on top, and 800 here was 843 on screen, which does not fit a 768px
    // display.
    set_default_size(1200, 690);
    // The floor the layout is designed against. Below this the three panes stop
    // being three panes: the member list has no width left to be a column and the
    // channel list does not fit its own rows. REQ-LAYOUT-1 and step 7's geometry
    // dump both refer to this number, so it lives here once.
    set_size_request(k_min_width, k_min_height);
    RestoreGeometry();
    get_style_context()->add_class("app-window");
    ApplyDarkTitlebar(*this);

    add_accel_group(m_accels);

    // Client-side decoration instead of the native caption bar. Windows paints
    // the caption through DWM, in the system colour - #2b2b2b in dark mode on
    // Windows 10 - so a black window gets a grey band across the top that no
    // stylesheet can reach. A GtkHeaderBar is drawn by GTK, which means it takes
    // the theme's colour, its border radius and its hover states, and it pulls
    // the menu bar up into the title strip instead of leaving it as a second
    // grey row underneath.
    m_header_bar.set_show_close_button(true);
    m_header_bar.get_style_context()->add_class("app-header");
    m_header_bar.pack_start(m_menu_bar);
    // set_titlebar, not an overlay wrapping it: GtkWindow only tells a header
    // bar that it is the titlebar when it is given the header bar itself, and
    // without that link the bar draws no title and its maximize button never
    // changes state.
    set_titlebar(m_header_bar);
    m_header_bar.show();

    // Every Windows user expects a double click in the title strip to toggle
    // maximize, and GTK3 does not do it on its own here. The first press still
    // falls through to GTK's own drag handling; the second one would have
    // started a drag that is already in progress, so swallowing it costs
    // nothing.
    m_header_bar.signal_button_press_event().connect([this](GdkEventButton *event) {
        if (event->button != 1) return false;

        // The top edge and the two top corners live inside the title strip, so
        // they are hit-tested here instead of by a strip laid over the bar: an
        // overlay cannot wrap the header bar without breaking the link that
        // makes it a titlebar in the first place.
        constexpr int kEdge = 5;
        constexpr int kCorner = 10;
        const int width = m_header_bar.get_width();
        const bool top_left = event->y < kCorner && event->x < kCorner;
        const bool top_right = event->y < kCorner && event->x > width - kCorner;

        if ((event->y < kEdge || top_left || top_right) && !is_maximized()) {
            const auto edge = top_left ? Gdk::WINDOW_EDGE_NORTH_WEST
                             : top_right ? Gdk::WINDOW_EDGE_NORTH_EAST
                                         : Gdk::WINDOW_EDGE_NORTH;
            begin_resize_drag(edge, event->button,
                              static_cast<int>(event->x_root), static_cast<int>(event->y_root), event->time);
            return true;
        }

        // Every Windows user expects a double click in the title strip to toggle
        // maximize, and GTK3 does not do it on its own here. The first press
        // still falls through to GTK's own drag handling; the second one would
        // have started a drag that is already in progress, so swallowing it
        // costs nothing.
        if (event->type != GDK_2BUTTON_PRESS) return false;
        if (is_maximized())
            unmaximize();
        else
            maximize();
        return true;
    });

    // Remember the shape of the window. The configure event is the obvious hook
    // and it is connected, but on Windows a window resized by the system sizing
    // loop reports no configure event to the widget: the only path that ever
    // fired here was the maximize. The allocation always changes, so that is
    // what the size is read from - the content box's allocation, not the
    // window's, because set_default_size sizes the content and GTK adds the
    // title strip afterwards. Storing the window's own height means every
    // launch is one titlebar taller than the last.
    m_main_box.signal_size_allocate().connect([this](Gtk::Allocation &allocation) {
        if (is_maximized() || m_geometry_maximized) return;
        if (allocation.get_width() <= 0 || allocation.get_height() <= 0) return;
        m_geometry_width = allocation.get_width();
        m_geometry_height = allocation.get_height();
        ScheduleGeometrySave();
    });

    signal_configure_event().connect([this](GdkEventConfigure *event) {
        if (is_maximized() || m_geometry_maximized) return false;
        // The configure event reports the whole window, and the content is what
        // is restored, so this is only a fallback and only one way: it must not
        // overwrite a value the allocation already read correctly.
        if (m_geometry_width > 0 && m_geometry_height > 0) return false;
        m_geometry_width = event->width;
        m_geometry_height = event->height;
        ScheduleGeometrySave();
        return false;
    });

    signal_window_state_event().connect([this](GdkEventWindowState *event) {
        if (!(event->changed_mask & GDK_WINDOW_STATE_MAXIMIZED)) return false;
        m_geometry_maximized = (event->new_window_state & GDK_WINDOW_STATE_MAXIMIZED) != 0;
        ScheduleGeometrySave();
        // Coming back from maximized, GTK restores the rectangle it remembered at
        // the moment of the maximize. On a launch that started maximized, that
        // rectangle is the placement GTK invented, not the one in the settings
        // file - so the saved spot is re-applied and the reader's window comes
        // back where they left it.
        if (!m_geometry_maximized && m_geometry_x >= 0 && m_geometry_y >= 0 &&
            PointIsReachable(m_geometry_x, m_geometry_y)) {
            Platform::SetWindowPosition(*this, m_geometry_x, m_geometry_y);
        }
        return false;
    });

    // A move reaches this backend as nothing at all: GTK3 hands the drag to the
    // window manager and the new rectangle is only visible by asking for it, so
    // the configure signal above never fires on Windows and neither does any
    // other. The place is therefore asked for on a slow timer. get_position is a
    // GetWindowRect; the answer is compared, so the settings file is only touched
    // when the window really moved.
    Glib::signal_timeout().connect([this]() {
        TrackWindowPosition();
        return true;
    }, 1000);

    // The saved place cannot be applied before the window exists to receive it,
    // and applying it before mapping loses to the placeholder the window manager
    // picks at show time. One shot, on the first map.
    signal_map().connect([this]() {
        if (!m_geometry_position_pending) return;
        m_geometry_position_pending = false;
        if (!Platform::SetWindowPosition(*this, m_geometry_x, m_geometry_y)) {
            spdlog::get("discord")->warn("could not restore the window position to {},{}", m_geometry_x, m_geometry_y);
        }
    });

    // The close button, Alt+F4 and the tray quit all reach the window this way.
    // The place is read one last time before the window stops existing: the poll
    // above runs on a one second beat, so a window dragged somewhere and closed
    // straight after has not been asked yet, and saving the last polled place
    // would remember where the window used to be.
    signal_delete_event().connect([this](GdkEventAny *) {
        TrackWindowPosition();
        // That read schedules a save of its own, which the save right below is
        // already doing - and a timer holding a window on its way out is worse
        // than a timer that never fires.
        if (m_geometry_timer.connected()) m_geometry_timer.disconnect();
        SaveGeometry();
        return false;
    });

    m_content_box.set_hexpand(true);
    m_content_box.set_vexpand(true);
    m_content_box.show();

    m_main_box.add(m_content_box);
    m_main_box.show();

    auto *member_list = m_members.GetRoot();
    auto *chat = m_chat.GetRoot();

    // The empty state offers one button, and it does the same thing the Discord
    // menu does, so it goes through the same signal rather than reaching for the
    // client itself.
    m_chat.signal_action_connect().connect([this]() {
        m_signal_action_connect.emit();
    });
    m_chat.signal_action_set_token().connect([this]() {
        m_signal_action_set_token.emit();
    });

    // The channel list's error state offers the same retry the empty column does,
    // for the same reason and through the same signal.
    m_channel_list.signal_action_connect().connect([this]() {
        m_signal_action_connect.emit();
    });

    chat->set_vexpand(true);
    chat->set_hexpand(true);
    chat->show();

#ifdef WITH_LIBHANDY
    m_channel_list.signal_action_open_new_tab().connect([this](Snowflake id) {
        m_chat.OpenNewTab(id);
    });
#endif

    m_channel_list.SetClassic(Abaddon::Get().GetSettings().ClassicChannels);
    m_channel_list.set_vexpand(true);
    m_channel_list.set_size_request(-1, -1);
    m_channel_list.show();

    member_list->set_vexpand(true);
    member_list->show();

    m_friends.set_vexpand(true);
    m_friends.set_hexpand(true);
    m_friends.show();

    m_content_stack.add(*chat, "chat");
    m_content_stack.add(m_friends, "friends");
    m_content_stack.set_vexpand(true);
    m_content_stack.set_hexpand(true);
    m_content_stack.set_visible_child("chat");
    m_content_stack.show();

    m_left_pane.add(m_channel_list);
#ifdef WITH_VOICE
    m_left_pane.add(m_voice_info);
#endif
    m_left_pane.show();

    m_chan_content_paned.pack1(m_left_pane);
    m_chan_content_paned.pack2(m_content_members_paned);
    m_chan_content_paned.child_property_shrink(m_content_members_paned) = true;
    m_chan_content_paned.child_property_resize(m_content_members_paned) = true;
    m_chan_content_paned.child_property_shrink(m_left_pane) = true;
    m_chan_content_paned.child_property_resize(m_left_pane) = true;
    m_chan_content_paned.set_position(200);
    m_chan_content_paned.show();
    m_content_box.add(m_chan_content_paned);
    m_channel_list.UsePanedHack(m_chan_content_paned);

    m_content_members_paned.pack1(m_content_stack);
    m_content_members_paned.pack2(*member_list);
    m_content_members_paned.child_property_shrink(m_content_stack) = true;
    m_content_members_paned.child_property_resize(m_content_stack) = true;
    m_content_members_paned.child_property_shrink(*member_list) = true;
    m_content_members_paned.child_property_resize(*member_list) = true;
    int w, h;
    get_default_size(w, h); // :s
    m_content_members_paned.set_position(w - m_chan_content_paned.get_position() - 150);
    m_content_members_paned.show();

    // `set_visible` on the overlay's children plus the overlay itself is what
    // makes them accept the press: an unrealized EventBox has no window, and an
    // event box with no window is a rectangle that cannot see the mouse.
    SetupResizeBorders();
    add(m_root_overlay);
    m_root_overlay.show();

    SetupMenu();
    SetupDND();
    UpdateMembersPaneVisibility();
    UpdateChannelPaneVisibility();
}

void MainWindow::UpdateComponents() {
    bool discord_active = Abaddon::Get().IsDiscordActive();

    // The empty column is the whole window while signed out, so it is told which
    // of the three situations it is in every time anything about the connection
    // changes.
    m_chat.UpdatePlaceholder(discord_active, Abaddon::Get().IsDiscordReady(), !Abaddon::Get().GetDiscordToken().empty(), Abaddon::Get().IsTokenRejected());
    // The same four facts, at the same moment, to the two panes that also have a
    // state to show. Read once and passed down so all three cannot disagree.
    m_channel_list.UpdatePlaceholder(discord_active, Abaddon::Get().IsDiscordReady(), Abaddon::Get().IsTokenRejected());
    m_members.UpdatePlaceholder(discord_active, Abaddon::Get().IsDiscordReady(), Abaddon::Get().IsTokenRejected());

    if (!discord_active) {
        m_chat.Clear();
        m_members.Clear();
    } else {
        m_members.UpdateMemberList();
    }
    UpdateMembersPaneVisibility();
    UpdateChannelPaneVisibility();
    UpdateChannelListing();
}

// Signed out there is no guild, no channel and no DM, so the rail is 200px of
// nothing with a divider down the middle of the window, and the empty state is
// centred in what is left of it. The rail is hidden until there is a client to
// list, which is also what makes the placeholder read as the whole window.
//
// "A client to list" is ready, not started. Started is the moment a socket
// exists: on a hung or slow connection - a captive portal, a VPN that is not up,
// a TCP or TLS timeout - started stays true for minutes with nothing behind it,
// and the window sat as a 200px column headed "Direct Messages" with an empty
// box under it while the rest of the column said "Connecting to Discord".
//
// The menu state is part of the answer, the way it already is for the member
// pane: setting visibility straight from the menu made the toggle a suggestion
// that the next connection event overwrote, and with nothing to list it showed a
// titled empty column over a signed-out window.
void MainWindow::UpdateChannelPaneVisibility() {
    const bool have_client = Abaddon::Get().IsDiscordActive() && Abaddon::Get().IsDiscordReady();
    m_left_pane.set_visible(have_client && m_menu_view_channels.get_active());
}

// Everything UpdateComponents would do for a client that is not running, said
// outright for a client that is running but has no connection. A socket that has
// closed knows no guild, no channel and no DM, and the two things that read
// "started" - the rail and the "Connecting to Discord" copy - are both lies for
// as long as the client object has not been stopped yet.
void MainWindow::ShowDisconnectedState() {
    m_left_pane.set_visible(false);
    m_chat.Clear();
    m_chat.UpdatePlaceholder(false, false, !Abaddon::Get().GetDiscordToken().empty(), Abaddon::Get().IsTokenRejected());
    m_channel_list.UpdatePlaceholder(false, false, Abaddon::Get().IsTokenRejected());
    m_members.UpdatePlaceholder(false, false, Abaddon::Get().IsTokenRejected());
    m_members.Clear();
}

void MainWindow::UpdateMembers() {
    m_members.UpdateMemberList();
}

void MainWindow::UpdateChannelListing() {
    m_channel_list.UpdateListing();
}

void MainWindow::UpdateChatWindowContents() {
    auto &discord = Abaddon::Get().GetDiscordClient();
    auto msgs = discord.GetMessagesForChannel(m_chat.GetActiveChannel(), 50);
    m_chat.SetMessages(msgs);
    m_members.UpdateMemberList();
}

void MainWindow::UpdateChatActiveChannel(Snowflake id, bool expand_to) {
    m_chat.SetActiveChannel(id);
    m_members.SetActiveChannel(id);
    m_channel_list.SetActiveChannel(id, expand_to);
    m_content_stack.set_visible_child("chat");
    UpdateMembersPaneVisibility();
}

void MainWindow::UpdateMembersPaneVisibility() {
    // Clearing the chat sets the active channel to Invalid, so this is the same
    // question as "is a conversation open" and it is answered the same way the
    // placeholder is.
    const bool have_channel = m_chat.GetActiveChannel().IsValid();
    m_members.GetRoot()->set_visible(have_channel && m_menu_view_members.get_active());
}

// A decorated GTK3 window still needs to be resizable, and the way GTK3 finds
// the resize border is by asking the decoration node for its shadow extents.
// themes/build.mjs paints a 1px border and no shadow, so that number is zero
// and every edge drag lands on whatever widget is under it. The fix is to lay
// strips over the frame and make the same call GTK would have made.
void MainWindow::SetupResizeBorders() {
    m_root_overlay.add(m_main_box);
    m_root_overlay.set_hexpand(true);
    m_root_overlay.set_vexpand(true);

    constexpr int kEdge = 5;
    constexpr int kCorner = 10;

    // The top edge and the top corners belong to the title strip and are
    // handled by the header bar's own press handler, so these six are the rest
    // of the frame. Edges first, corners last: a later overlay child sits above
    // an earlier one, and the reverse order gives the edges the corners.
    AddResizeBorder(m_root_overlay, Gdk::WINDOW_EDGE_WEST, Gtk::ALIGN_START, Gtk::ALIGN_FILL, kEdge, -1);
    AddResizeBorder(m_root_overlay, Gdk::WINDOW_EDGE_EAST, Gtk::ALIGN_END, Gtk::ALIGN_FILL, kEdge, -1);
    AddResizeBorder(m_root_overlay, Gdk::WINDOW_EDGE_SOUTH, Gtk::ALIGN_FILL, Gtk::ALIGN_END, -1, kEdge);
    AddResizeBorder(m_root_overlay, Gdk::WINDOW_EDGE_SOUTH_WEST, Gtk::ALIGN_START, Gtk::ALIGN_END, kCorner, kCorner);
    AddResizeBorder(m_root_overlay, Gdk::WINDOW_EDGE_SOUTH_EAST, Gtk::ALIGN_END, Gtk::ALIGN_END, kCorner, kCorner);

    // The pointer affordance for the top edge: the strips give the other edges
    // their cursor from their own GdkWindow, and the header bar has to do it
    // from wherever the pointer is inside it.
    m_header_bar.add_events(Gdk::POINTER_MOTION_MASK);
    m_header_bar.signal_motion_notify_event().connect([this](GdkEventMotion *event) {
        auto window = m_header_bar.get_window();
        if (!window) return false;
        auto display = Gdk::Display::get_default();
        if (!display) return false;

        constexpr int kEdge = 5;
        constexpr int kCorner = 10;
        const int width = m_header_bar.get_width();
        const bool top_left = event->y < kCorner && event->x < kCorner;
        const bool top_right = event->y < kCorner && event->x > width - kCorner;

        Gdk::CursorType type = Gdk::ARROW;
        if (top_left || top_right)
            type = top_left ? Gdk::TOP_LEFT_CORNER : Gdk::TOP_RIGHT_CORNER;
        else if (event->y < kEdge)
            type = Gdk::SB_V_DOUBLE_ARROW;
        else if (event->y < kCorner && (event->x < kCorner || event->x > width - kCorner))
            type = event->x < kCorner ? Gdk::TOP_LEFT_CORNER : Gdk::TOP_RIGHT_CORNER;

        window->set_cursor(Gdk::Cursor::create(display, type));
        return false;
    });
}

void MainWindow::AddResizeBorder(Gtk::Overlay &overlay, Gdk::WindowEdge edge, Gtk::Align halign, Gtk::Align valign, int width, int height) {
    auto &box = m_resize_borders[m_resize_border_count++];
    box.set_halign(halign);
    box.set_valign(valign);
    box.set_size_request(width, height);
    box.set_events(Gdk::BUTTON_PRESS_MASK);
    // An event box with a visible window would paint a rectangle over the
    // frame it is covering; the window is still there with it off, which is
    // all the event needs.
    box.set_visible_window(false);

    box.signal_button_press_event().connect([this, edge](GdkEventButton *event) {
        if (event->button != 1) return false;
        // A maximized window has no edges to drag, and begin_resize_drag on one
        // puts GTK into a state it will not come out of on its own.
        if (is_maximized()) return false;
        begin_resize_drag(edge, event->button,
                          static_cast<int>(event->x_root), static_cast<int>(event->y_root), event->time);
        return true;
    });

    // The cursor is the only affordance telling a user the frame is grabbable,
    // and it is set on the box's own GdkWindow because the pointer is over the
    // box rather than over the window.
    box.signal_realize().connect([&box, edge]() {
        if (!box.get_window()) return;
        auto display = Gdk::Display::get_default();
        if (!display) return;

        Gdk::CursorType type = Gdk::SB_V_DOUBLE_ARROW;
        switch (edge) {
            case Gdk::WINDOW_EDGE_EAST:
            case Gdk::WINDOW_EDGE_WEST:
                type = Gdk::SB_H_DOUBLE_ARROW;
                break;
            case Gdk::WINDOW_EDGE_NORTH_WEST:
                type = Gdk::TOP_LEFT_CORNER;
                break;
            case Gdk::WINDOW_EDGE_NORTH_EAST:
                type = Gdk::TOP_RIGHT_CORNER;
                break;
            case Gdk::WINDOW_EDGE_SOUTH_WEST:
                type = Gdk::BOTTOM_LEFT_CORNER;
                break;
            case Gdk::WINDOW_EDGE_SOUTH_EAST:
                type = Gdk::BOTTOM_RIGHT_CORNER;
                break;
            default:
                break;
        }
        box.get_window()->set_cursor(Gdk::Cursor::create(display, type));
    });

    overlay.add_overlay(box);
    box.show();
}

void MainWindow::RestoreGeometry() {
    const auto &settings = Abaddon::Get().GetSettings();

    // The saved size can belong to a monitor that is not here any more, and
    // set_default_size accepts 4000x3000 on a 1366x768 screen without complaint.
    // These are content pixels: the title strip and the 1px border are added on
    // top of them, so the screen limit has to leave room for both.
    constexpr int kChrome = 48;
    int width = std::clamp(settings.WindowWidth, 420, 8000);
    int height = std::clamp(settings.WindowHeight, 300, 8000);
    if (auto screen = Gdk::Screen::get_default()) {
        width = std::min(width, screen->get_width() - 2);
        height = std::min(height, screen->get_height() - kChrome);
    }

    set_default_size(width, height);

    // Where it sits, when it has a place of its own. A saved spot with no monitor
    // under it is not a place - opening there puts the window off the edge of the
    // desktop with nothing but the taskbar's window menu to drag it back.
    if (settings.WindowX >= 0 && settings.WindowY >= 0 &&
        PointIsReachable(settings.WindowX, settings.WindowY)) {
        m_geometry_x = settings.WindowX;
        m_geometry_y = settings.WindowY;
        // Applied on the first map, not here: an unmapped window's position is a
        // request the window manager may ignore, and gtk_window_move's request is
        // the one that walks the window up the screen. A maximized launch has no
        // free place to restore - the window manager owns it.
        m_geometry_position_pending = !settings.WindowMaximized;
    }

    m_geometry_width = width;
    m_geometry_height = height;
    m_geometry_maximized = settings.WindowMaximized;
    if (m_geometry_maximized) maximize();
}

void MainWindow::ScheduleGeometrySave() {
    if (m_geometry_timer.connected()) m_geometry_timer.disconnect();
    m_geometry_timer = Glib::signal_timeout().connect([this]() {
        return SaveGeometry();
    }, 700);
}

void MainWindow::TrackWindowPosition() {
    // A maximized window is the window manager's furniture: its place belongs to
    // the last free window, so nothing is taken from it. An unmapped one has no
    // place to read yet.
    if (!get_mapped() || is_maximized() || m_geometry_maximized) return;

    int x = 0;
    int y = 0;
    int width = 0;
    int height = 0;
    if (!Platform::GetWindowRectangle(*this, x, y, width, height)) return;

    // Mid-drag the window can hang past the edge of the desktop, and a position
    // that no monitor can hold is not one worth remembering.
    if (!PointIsReachable(x, y)) return;
    if (x == m_geometry_x && y == m_geometry_y) return;

    m_geometry_x = x;
    m_geometry_y = y;
    ScheduleGeometrySave();
}

bool MainWindow::SaveGeometry() {
    auto &settings = Abaddon::Get().GetSettings();
    if (settings.WindowWidth == m_geometry_width &&
        settings.WindowHeight == m_geometry_height &&
        settings.WindowMaximized == m_geometry_maximized &&
        settings.WindowX == m_geometry_x &&
        settings.WindowY == m_geometry_y) {
        return false;
    }

    settings.WindowWidth = m_geometry_width;
    settings.WindowHeight = m_geometry_height;
    settings.WindowMaximized = m_geometry_maximized;
    settings.WindowX = m_geometry_x;
    settings.WindowY = m_geometry_y;
    // Written now rather than only on a clean exit: a crash, a kill or a logout
    // should not cost the window size or its place.
    Abaddon::Get().SaveSettings();
    return false;
}

Snowflake MainWindow::GetChatActiveChannel() const {
    return m_chat.GetActiveChannel();
}

void MainWindow::UpdateChatNewMessage(const Message &data) {
    if (data.ChannelID == GetChatActiveChannel()) {
        m_chat.AddNewMessage(data);
    }
}

void MainWindow::UpdateChatMessageDeleted(Snowflake id, Snowflake channel_id) {
    if (channel_id == GetChatActiveChannel())
        m_chat.DeleteMessage(id);
}

void MainWindow::UpdateChatMessageUpdated(Snowflake id, Snowflake channel_id) {
    if (channel_id == GetChatActiveChannel())
        m_chat.UpdateMessage(id);
}

void MainWindow::UpdateChatPrependHistory(const std::vector<Message> &msgs) {
    m_chat.AddNewHistory(msgs); // given vector should be sorted ascending
}

void MainWindow::InsertChatInput(const std::string &text) {
    m_chat.InsertChatInput(text);
}

Snowflake MainWindow::GetChatOldestListedMessage() {
    return m_chat.GetOldestListedMessage();
}

void MainWindow::UpdateChatReactionAdd(Snowflake id, const Glib::ustring &param) {
    m_chat.UpdateReactions(id);
}

void MainWindow::UpdateChatReactionRemove(Snowflake id, const Glib::ustring &param) {
    m_chat.UpdateReactions(id);
}

void MainWindow::UpdateMenus() {
    OnDiscordSubmenuPopup();
    OnViewSubmenuPopup();
}

void MainWindow::ToggleMenuVisibility() {
    m_menu_bar.set_visible(!m_menu_bar.get_visible());
}

void MainWindow::EditMessage(Snowflake message_id) {
    m_chat.StartEditing(message_id);
}

#ifdef WITH_LIBHANDY
void MainWindow::GoBack() {
    m_chat.GoBack();
}

void MainWindow::GoForward() {
    m_chat.GoForward();
}

void MainWindow::GoToPreviousTab() {
    m_chat.GoToPreviousTab();
}

void MainWindow::GoToNextTab() {
    m_chat.GoToNextTab();
}

void MainWindow::GoToTab(int idx) {
    m_chat.GoToTab(idx);
}
#endif

void MainWindow::OnDiscordSubmenuPopup() {
    auto &discord = Abaddon::Get().GetDiscordClient();
    auto channel_id = GetChatActiveChannel();
    m_menu_discord_add_recipient.set_visible(false);
    if (channel_id.IsValid()) {
        auto channel = discord.GetChannel(channel_id);
        if (channel.has_value() && channel->GetDMRecipients().size() + 1 < 10)
            m_menu_discord_add_recipient.set_visible(channel->Type == ChannelType::GROUP_DM);
    }

    const bool discord_active = Abaddon::Get().GetDiscordClient().IsStarted();

    std::string token = Abaddon::Get().GetDiscordToken();
    m_menu_discord_connect.set_sensitive(!token.empty() && !discord_active);
    m_menu_discord_disconnect.set_sensitive(discord_active);
    m_menu_discord_set_token.set_sensitive(!discord_active);
#ifdef WITH_QRLOGIN
    m_menu_discord_login_qr.set_sensitive(!discord_active);
#endif
    m_menu_discord_set_status.set_sensitive(discord_active);
}

void MainWindow::OnViewSubmenuPopup() {
    auto &discord = Abaddon::Get().GetDiscordClient();
    const bool discord_active = discord.IsStarted();

    m_menu_view_friends.set_sensitive(discord_active);
    m_menu_view_mark_guild_as_read.set_sensitive(discord_active);

    auto channel_id = GetChatActiveChannel();
    m_menu_view_pins.set_sensitive(false);
    m_menu_view_threads.set_sensitive(false);
    if (channel_id.IsValid()) {
        if (auto channel = discord.GetChannel(channel_id); channel.has_value()) {
            m_menu_view_threads.set_sensitive(channel->Type == ChannelType::GUILD_TEXT || channel->IsThread());
            m_menu_view_pins.set_sensitive(channel->Type == ChannelType::GUILD_TEXT || channel->Type == ChannelType::DM || channel->Type == ChannelType::GROUP_DM || channel->IsThread());
        }
    }

#ifdef WITH_LIBHANDY
    // These two were the only items in the menu that nothing ever disabled, so a
    // reader with one channel open - or none - saw two bright items that could not
    // do anything. They ask the tab switcher whether the selected tab has anywhere
    // to go, which is the same question the activation path asks.
    m_menu_view_go_back.set_sensitive(m_chat.CanGoBack());
    m_menu_view_go_forward.set_sensitive(m_chat.CanGoForward());
#endif
}

ChannelList *MainWindow::GetChannelList() {
    return &m_channel_list;
}

ChatWindow *MainWindow::GetChatWindow() {
    return &m_chat;
}

MemberList *MainWindow::GetMemberList() {
    return &m_members;
}

void MainWindow::SetupMenu() {
    m_menu_discord.set_label("Discord");
    m_menu_discord.set_submenu(m_menu_discord_sub);
    m_menu_discord_connect.set_label("Connect");
    m_menu_discord_connect.set_sensitive(false);
    m_menu_discord_disconnect.set_label("Disconnect");
    m_menu_discord_disconnect.set_sensitive(false);
    m_menu_discord_set_token.set_label("Set Token");
    m_menu_discord_login_qr.set_label("Login with QR Code");
#ifndef WITH_QRLOGIN
    m_menu_discord_login_qr.set_sensitive(false);
    m_menu_discord_login_qr.set_tooltip_text("Not compiled with support");
#endif
    m_menu_discord_set_status.set_label("Set Status");
    m_menu_discord_set_status.set_sensitive(false);
    m_menu_discord_add_recipient.set_label("Add user to DM");

    // Ghost mode was a settings key with no way to reach it: the only surface
    // was editing [voice] ghost_mode by hand. It is a presence flag, so it lives
    // in the Discord menu next to Set Status, and it is written through on the
    // click so it survives a crash the way a real switch would.
    m_menu_discord_ghost_mode.set_label("Ghost Mode (hide speaking indicator)");
    m_menu_discord_ghost_mode.set_active(Abaddon::Get().GetSettings().GhostMode);
    m_menu_discord_ghost_mode.signal_toggled().connect([this]() {
        auto &settings = Abaddon::Get().GetSettings();
        if (settings.GhostMode == m_menu_discord_ghost_mode.get_active()) return;
        settings.GhostMode = m_menu_discord_ghost_mode.get_active();
        Abaddon::Get().SaveSettings();
    });

    m_menu_discord_sub.append(m_menu_discord_connect);
    m_menu_discord_sub.append(m_menu_discord_disconnect);
    m_menu_discord_sub.append(m_menu_discord_sep_session);
    m_menu_discord_sub.append(m_menu_discord_set_token);
    m_menu_discord_sub.append(m_menu_discord_login_qr);
    m_menu_discord_sub.append(m_menu_discord_add_recipient);
    m_menu_discord_sub.append(m_menu_discord_sep_status);
    m_menu_discord_sub.append(m_menu_discord_set_status);
    m_menu_discord_sub.append(m_menu_discord_sep_ghost);
    m_menu_discord_sub.append(m_menu_discord_ghost_mode);
    m_menu_discord.set_submenu(m_menu_discord_sub);

    m_menu_file.set_label("File");
    m_menu_file.set_submenu(m_menu_file_sub);
    m_menu_file_reload_css.set_label("Reload CSS");
    m_menu_file_clear_cache.set_label("Clear file cache");
    // The File menu is the only menu a signed-out user opens, and it had no way
    // out of the application - quitting meant the tray icon, which is not shown
    // unless [gui] hide_to_tray is set.
    m_menu_file_quit.set_label("Quit");
    m_menu_file_quit.add_accelerator("activate", m_accels, GDK_KEY_q, Gdk::CONTROL_MASK, Gtk::ACCEL_VISIBLE);
    m_menu_file_sub.append(m_menu_file_reload_css);
    m_menu_file_sub.append(m_menu_file_clear_cache);
    m_menu_file_sub.append(m_menu_file_sep_quit);
    m_menu_file_sub.append(m_menu_file_quit);

    m_menu_view.set_label("View");
    m_menu_view.set_submenu(m_menu_view_sub);
    // UpdateMenus() runs when client state changes, which is not the moment a reader
    // opens this menu: moving around inside one tab changes the history and touches
    // no gateway state at all, so the sensitivity was whatever it had been when the
    // menu was last rebuilt. Asking on show costs two map lookups and the handler
    // only sets sensitivity, so it cannot re-enter the popup.
    m_menu_view_sub.signal_show().connect([this]() {
        OnViewSubmenuPopup();
    });
    m_menu_view_friends.set_label("Friends");
    m_menu_view_pins.set_label("Pins");
    m_menu_view_threads.set_label("Threads");
    // "Mark Server as Read" is wide enough that its own visible shortcut ran into
    // the end of the label - GTK sizes a menu to its widest item, and the widest
    // item's accelerator starts exactly where its text stops. Shorter label, and
    // the sheet gives menus a minimum width so the shortcut column has slack.
    m_menu_view_mark_guild_as_read.set_label("Mark Server Read");
    m_menu_view_mark_guild_as_read.add_accelerator("activate", m_accels, GDK_KEY_Escape, Gdk::SHIFT_MASK, Gtk::ACCEL_VISIBLE);
    m_menu_view_channels.set_label("Channels");
    m_menu_view_channels.add_accelerator("activate", m_accels, GDK_KEY_L, Gdk::CONTROL_MASK, Gtk::ACCEL_VISIBLE);
    m_menu_view_channels.set_active(Abaddon::Get().GetSettings().ShowChannelPane);
    m_menu_view_members.set_label("Members");
    m_menu_view_members.add_accelerator("activate", m_accels, GDK_KEY_M, Gdk::CONTROL_MASK, Gtk::ACCEL_VISIBLE);
    m_menu_view_members.set_active(Abaddon::Get().GetSettings().ShowMemberPane);
#ifdef WITH_LIBHANDY
    m_menu_view_go_back.set_label("Go Back");
    m_menu_view_go_forward.set_label("Go Forward");
    m_menu_view_go_back.add_accelerator("activate", m_accels, GDK_KEY_Left, Gdk::MOD1_MASK, Gtk::ACCEL_VISIBLE);
    m_menu_view_go_forward.add_accelerator("activate", m_accels, GDK_KEY_Right, Gdk::MOD1_MASK, Gtk::ACCEL_VISIBLE);
#endif
    m_menu_view_sub.append(m_menu_view_friends);
    m_menu_view_sub.append(m_menu_view_pins);
    m_menu_view_sub.append(m_menu_view_threads);
    m_menu_view_sub.append(m_menu_view_mark_guild_as_read);
    m_menu_view_sub.append(m_menu_view_sep_places);
    m_menu_view_sub.append(m_menu_view_channels);
    m_menu_view_sub.append(m_menu_view_members);
#ifdef WITH_LIBHANDY
    m_menu_view_sub.append(m_menu_view_sep_history);
    m_menu_view_sub.append(m_menu_view_go_back);
    m_menu_view_sub.append(m_menu_view_go_forward);
#endif

    m_menu_bar.append(m_menu_file);
    m_menu_bar.append(m_menu_discord);
    m_menu_bar.append(m_menu_view);

    if (Abaddon::Get().GetSettings().AltMenu) {
        auto set_hide_cb = [this](Gtk::Menu &menu) {
            for (auto *child : menu.get_children()) {
                auto *item = dynamic_cast<Gtk::MenuItem *>(child);
                if (item != nullptr) {
                    item->signal_activate().connect([this]() {
                        m_menu_bar.hide();
                    });
                }
            }
        };
        set_hide_cb(m_menu_discord_sub);
        set_hide_cb(m_menu_file_sub);
        set_hide_cb(m_menu_view_sub);
        m_menu_bar.show_all_children();
    } else {
        m_menu_bar.show_all();
    }

    m_menu_discord_connect.signal_activate().connect([this] {
        m_signal_action_connect.emit();
    });

    m_menu_discord_disconnect.signal_activate().connect([this] {
        m_signal_action_disconnect.emit();
    });

    m_menu_discord_set_token.signal_activate().connect([this] {
        m_signal_action_set_token.emit();
    });

    m_menu_discord_login_qr.signal_activate().connect([this] {
        m_signal_action_login_qr.emit();
    });

    m_menu_file_reload_css.signal_activate().connect([this] {
        m_signal_action_reload_css.emit();
    });

    m_menu_discord_set_status.signal_activate().connect([this] {
        m_signal_action_set_status.emit();
    });

    m_menu_file_clear_cache.signal_activate().connect([this] {
        // File > Clear file cache deleted files and then said nothing at all: no
        // confirmation, no count, no error - the same nothing whether it removed
        // forty images or found an empty folder. Framed by putting a file in the
        // cache, clicking the item, and watching the window stay exactly as it
        // was. The menu is silent by design, so the answer goes where every other
        // answer in this client goes.
        const auto result = Abaddon::Get().GetImageManager().ClearCacheReported();

        std::string message;
        if (result.Removed == 0 && result.Failed == 0) {
            message = "The file cache was already empty.";
        } else {
            message = "Cleared " + std::to_string(result.Removed) + (result.Removed == 1 ? " file" : " files") + ", freeing " + HumanReadableBytes(result.Bytes) + ".";
            if (result.Failed > 0) {
                message += "\n\n" + std::to_string(result.Failed) + (result.Failed == 1 ? " file" : " files") + " could not be removed, usually because an image is still being read. Clearing again will take them.";
            }
        }

        ConfirmDialog::ShowMessage(*this, "File cache", message);
    });

    m_menu_file_quit.signal_activate().connect([this] {
        m_signal_action_quit.emit();
    });

    m_menu_discord_add_recipient.signal_activate().connect([this] {
        m_signal_action_add_recipient.emit(GetChatActiveChannel());
    });

    m_menu_view_friends.signal_activate().connect([this] {
        UpdateChatActiveChannel(Snowflake::Invalid, true);
        m_members.UpdateMemberList();
        m_content_stack.set_visible_child("friends");
    });

    m_menu_view_pins.signal_activate().connect([this] {
        m_signal_action_view_pins.emit(GetChatActiveChannel());
    });

    m_menu_view_threads.signal_activate().connect([this] {
        m_signal_action_view_threads.emit(GetChatActiveChannel());
    });

    m_menu_view_mark_guild_as_read.signal_activate().connect([this] {
        auto &discord = Abaddon::Get().GetDiscordClient();
        const auto channel_id = GetChatActiveChannel();
        const auto channel = discord.GetChannel(channel_id);
        if (channel.has_value() && channel->GuildID.has_value()) {
            discord.MarkGuildAsRead(*channel->GuildID, NOOP_CALLBACK);
        }
    });

    m_menu_view_channels.signal_activate().connect([this]() {
        // The item is the only place this choice lived: it called the visibility
        // updater and wrote nothing down, so the pane came back on the next launch.
        // SettingsManager flushes changed values when the client closes.
        Abaddon::Get().GetSettings().ShowChannelPane = m_menu_view_channels.get_active();
        UpdateChannelPaneVisibility();
    });

    m_menu_view_members.signal_activate().connect([this]() {
        Abaddon::Get().GetSettings().ShowMemberPane = m_menu_view_members.get_active();
        UpdateMembersPaneVisibility();
    });

#ifdef WITH_LIBHANDY
    m_menu_view_go_back.signal_activate().connect([this] {
        GoBack();
    });

    m_menu_view_go_forward.signal_activate().connect([this] {
        GoForward();
    });
#endif
}

void MainWindow::SetupDND() {
    std::vector<Gtk::TargetEntry> targets;
    targets.emplace_back("text/uri-list", Gtk::TargetFlags(0), 0);
    drag_dest_set(targets, Gtk::DEST_DEFAULT_DROP | Gtk::DEST_DEFAULT_MOTION | Gtk::DEST_DEFAULT_HIGHLIGHT, Gdk::DragAction::ACTION_COPY);
    signal_drag_data_received().connect([this](const Glib::RefPtr<Gdk::DragContext> &ctx, int x, int y, const Gtk::SelectionData &selection, guint info, guint time) {
        HandleDroppedURIs(selection);
    });
}

void MainWindow::HandleDroppedURIs(const Gtk::SelectionData &selection) {
    for (const auto &uri : selection.get_uris()) {
        // not using Glib::get_filename_for_uri or whatever because the conversion is BAD (on windows at least)
        m_chat.AddAttachment(Gio::File::create_for_uri(uri));
    }
}

MainWindow::type_signal_action_connect MainWindow::signal_action_connect() {
    return m_signal_action_connect;
}

MainWindow::type_signal_action_disconnect MainWindow::signal_action_disconnect() {
    return m_signal_action_disconnect;
}

MainWindow::type_signal_action_set_token MainWindow::signal_action_set_token() {
    return m_signal_action_set_token;
}

MainWindow::type_signal_action_login_qr MainWindow::signal_action_login_qr() {
    return m_signal_action_login_qr;
}

MainWindow::type_signal_action_reload_css MainWindow::signal_action_reload_css() {
    return m_signal_action_reload_css;
}

MainWindow::type_signal_action_set_status MainWindow::signal_action_set_status() {
    return m_signal_action_set_status;
}

MainWindow::type_signal_action_quit MainWindow::signal_action_quit() {
    return m_signal_action_quit;
}

MainWindow::type_signal_action_add_recipient MainWindow::signal_action_add_recipient() {
    return m_signal_action_add_recipient;
}

MainWindow::type_signal_action_view_pins MainWindow::signal_action_view_pins() {
    return m_signal_action_view_pins;
}

MainWindow::type_signal_action_view_threads MainWindow::signal_action_view_threads() {
    return m_signal_action_view_threads;
}