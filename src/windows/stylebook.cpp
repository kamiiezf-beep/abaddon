#include "stylebook.hpp"

#include <gtkmm/checkbutton.h>
#include <gtkmm/entry.h>
#include <gtkmm/eventbox.h>
#include <gtkmm/image.h>
#include <gtkmm/label.h>
#include <gtkmm/listbox.h>
#include <gtkmm/radiobutton.h>
#include <gtkmm/scrolledwindow.h>
#include <gtkmm/separator.h>
#include <gtkmm/switch.h>

#include <string>
#include <tuple>
#include <utility>
#include <vector>

// The style classes are added with a literal at every call site on purpose.
// themes/tests/theme.test.mjs checks that every `.{class}` selector in a sheet
// exists as an add_class("...") call in src/, which catches a selector that was
// renamed on one side only - a rule that silently paints nothing. Passing the
// name through a helper parameter would hide every class on this page from that
// check.
namespace {
Gtk::Label *MakeLabel(const Glib::ustring &text, float xalign = 0.0) {
    auto *label = Gtk::make_managed<Gtk::Label>(text, xalign);
    label->set_halign(Gtk::ALIGN_START);
    return label;
}

Gtk::Button *MakeButton(const Glib::ustring &text) {
    return Gtk::make_managed<Gtk::Button>(text);
}
} // namespace

StylebookWindow::StylebookWindow()
    : m_page(Gtk::ORIENTATION_VERTICAL, 0) {
    set_title("Abaddon");
    // Content pixels: the 41px title strip is added on top, so 720 does not fit
    // a 768px display.
    set_default_size(760, 690);
    get_style_context()->add_class("app-window");
    get_style_context()->add_class("stylebook");

    m_header.set_show_close_button(true);
    m_header.set_title("Abaddon");
    m_header.set_subtitle("stylebook");
    m_header.get_style_context()->add_class("app-header");
    set_titlebar(m_header);
    m_header.show();

    m_scroll.get_style_context()->add_class("stylebook-scroll");
    m_scroll.set_policy(Gtk::POLICY_NEVER, Gtk::POLICY_AUTOMATIC);
    m_scroll.set_hexpand(true);
    m_scroll.set_vexpand(true);

    m_page.set_margin_start(22);
    m_page.set_margin_end(22);
    m_page.set_margin_top(14);
    m_page.set_margin_bottom(28);
    m_page.set_spacing(0);

    BuildType();
    BuildButtons();
    BuildControls();
    BuildRail();
    BuildPlaceholder();
    BuildMessages();
    BuildEmbed();
    BuildLists();
    BuildInput();

    m_scroll.add(m_page);
    m_scroll.show();
    add(m_scroll);
    // Everything below was packed into boxes that were shown as they were made,
    // but a label packed into a shown box is still hidden until something shows
    // it: GTK's default for a new widget is unmapped.
    show_all_children();
}

Gtk::Box &StylebookWindow::AddRow(int spacing) {
    m_boxes.emplace_back(std::make_unique<Gtk::Box>(Gtk::ORIENTATION_HORIZONTAL, spacing));
    auto &box = *m_boxes.back();
    box.set_margin_bottom(12);
    m_page.pack_start(box, Gtk::PACK_SHRINK);
    box.show();
    return box;
}

Gtk::Box &StylebookWindow::AddColumn(int spacing) {
    m_boxes.emplace_back(std::make_unique<Gtk::Box>(Gtk::ORIENTATION_VERTICAL, spacing));
    auto &box = *m_boxes.back();
    box.set_margin_bottom(12);
    m_page.pack_start(box, Gtk::PACK_SHRINK);
    box.show();
    return box;
}

void StylebookWindow::AddSection(const Glib::ustring &title) {
    auto *label = Gtk::make_managed<Gtk::Label>(title);
    label->set_halign(Gtk::ALIGN_START);
    label->set_xalign(0.0);
    label->set_margin_top(m_boxes.empty() ? 6 : 18);
    label->set_margin_bottom(8);
    label->get_style_context()->add_class("stylebook-section");
    m_page.pack_start(*label, Gtk::PACK_SHRINK);
}

void StylebookWindow::BuildType() {
    AddSection("Type");
    auto &column = AddColumn(4);

    auto *display = MakeLabel("Display");
    display->get_style_context()->add_class("stylebook-display");
    column.pack_start(*display, Gtk::PACK_SHRINK);

    auto *heading = MakeLabel("Heading");
    heading->get_style_context()->add_class("stylebook-heading");
    column.pack_start(*heading, Gtk::PACK_SHRINK);

    auto *body = MakeLabel("Body text sits here at the size the channel list and the message body use.");
    body->get_style_context()->add_class("stylebook-body");
    column.pack_start(*body, Gtk::PACK_SHRINK);

    auto *muted = MakeLabel("Secondary text is the timestamp, the topic, the count.");
    muted->get_style_context()->add_class("stylebook-muted");
    column.pack_start(*muted, Gtk::PACK_SHRINK);

    auto *caption = MakeLabel("CAPTION / 11");
    caption->get_style_context()->add_class("stylebook-caption");
    column.pack_start(*caption, Gtk::PACK_SHRINK);
}

void StylebookWindow::BuildButtons() {
    AddSection("Buttons");
    auto &row = AddRow();

    row.pack_start(*MakeButton("Default"), Gtk::PACK_SHRINK);

    auto *suggested = MakeButton("Connect to Discord");
    suggested->get_style_context()->add_class("suggested-action");
    row.pack_start(*suggested, Gtk::PACK_SHRINK);

    auto *destructive = MakeButton("Disconnect");
    destructive->get_style_context()->add_class("destructive-action");
    row.pack_start(*destructive, Gtk::PACK_SHRINK);

    auto *flat = MakeButton("Flat");
    flat->get_style_context()->add_class("flat");
    row.pack_start(*flat, Gtk::PACK_SHRINK);

    auto *disabled = MakeButton("Disabled");
    disabled->set_sensitive(false);
    row.pack_start(*disabled, Gtk::PACK_SHRINK);
}

void StylebookWindow::BuildControls() {
    AddSection("Controls");
    auto &row = AddRow(14);

    auto *entry = Gtk::make_managed<Gtk::Entry>();
    entry->set_placeholder_text("Message #general");
    entry->set_width_chars(24);
    row.pack_start(*entry, Gtk::PACK_SHRINK);

    auto *toggle = Gtk::make_managed<Gtk::Switch>();
    toggle->set_valign(Gtk::ALIGN_CENTER);
    row.pack_start(*toggle, Gtk::PACK_SHRINK);
    row.pack_start(*Gtk::make_managed<Gtk::CheckButton>("Show members"), Gtk::PACK_SHRINK);
    row.pack_start(*Gtk::make_managed<Gtk::RadioButton>("Online"), Gtk::PACK_SHRINK);
}

void StylebookWindow::BuildRail() {
    AddSection("Guild rail");

    // The rail is the one column of the client that is pure chrome: a scroller
    // holding a listbox of 48px items, with the unread marker drawn as a
    // gradient on the item itself. Without a connection it is never built, so
    // this is the only place its padding, its hover and its marker can be seen.
    auto *scroll = Gtk::make_managed<Gtk::ScrolledWindow>();
    scroll->get_style_context()->add_class("guild-list-scroll");
    scroll->set_policy(Gtk::POLICY_NEVER, Gtk::POLICY_NEVER);
    scroll->set_halign(Gtk::ALIGN_START);
    scroll->set_margin_bottom(14);

    auto *rail = Gtk::make_managed<Gtk::ListBox>();
    rail->get_style_context()->add_class("classic-guild-list");
    rail->set_selection_mode(Gtk::SELECTION_NONE);

    // The real rail opens with the DM button, which is a 48px event box holding
    // a theme icon rather than a guild avatar. It belongs on this page for the
    // same reason the rest of the rail does - signed out it does not exist - and
    // it is also the cheapest proof that the icon theme is loadable at all: a
    // named theme with no loader behind it draws this as an empty square and
    // says nothing.
    auto *dm = Gtk::make_managed<Gtk::EventBox>();
    dm->get_style_context()->add_class("classic-guild-list-dm");
    dm->set_size_request(48, 48);
    dm->set_tooltip_text("Direct messages");

    auto *dm_icon = Gtk::make_managed<Gtk::Image>();
    dm_icon->property_icon_name() = "system-users-symbolic";
    dm_icon->property_icon_size() = Gtk::ICON_SIZE_DND;
    dm->add(*dm_icon);
    dm->show_all_children();
    rail->append(*dm);

    for (const auto &[initial, unread] : std::vector<std::pair<std::string, bool>> {
             {"@", false}, {"A", true}, {"S", false}, {"Y", false}}) {
        auto *item = Gtk::make_managed<Gtk::EventBox>();
        item->get_style_context()->add_class("classic-guild-list-guild");
        if (unread) item->get_style_context()->add_class("has-unread");

        // The client puts a 48px pixbuf here and GTK3 does not clip a pixbuf to
        // a border radius, so the real icons are square. The stand-in is a
        // rounded tile with the guild's initial, the same trade the avatars make.
        auto *disc = Gtk::make_managed<Gtk::Box>(Gtk::ORIENTATION_VERTICAL, 0);
        disc->get_style_context()->add_class("stylebook-rail-disc");
        disc->set_size_request(48, 48);
        // The real item is a box with padding-left: 10px around the icon, and
        // the unread marker is a 7px dot painted on the item at x 0. A tile
        // flush against the item's left edge covers that dot completely, which
        // is exactly what happened the first time this was looked at.
        disc->set_margin_start(10);

        auto *label = Gtk::make_managed<Gtk::Label>(initial);
        label->get_style_context()->add_class("stylebook-rail-initial");
        label->set_halign(Gtk::ALIGN_CENTER);
        label->set_valign(Gtk::ALIGN_CENTER);
        disc->pack_start(*label, Gtk::PACK_EXPAND_WIDGET);

        item->add(*disc);
        item->show_all_children();
        rail->append(*item);
    }

    scroll->add(*rail);
    scroll->show_all_children();
    m_page.pack_start(*scroll, Gtk::PACK_SHRINK);
}

void StylebookWindow::BuildPlaceholder() {
    AddSection("Empty chat");

    // The sheet draws this at two sizes and the difference is the whole point:
    // signed out is the first thing a new install shows and the only state with an
    // action, so it gets the larger headline; every other state is one the reader
    // drove to and stays quiet. Without a connection the real one is the only
    // thing in the window, so this page is the only place both can be seen at
    // once, at full width, against the same black.
    //
    // Stacked rather than side by side: each pane is the whole chat column in the
    // real window, and two half-width panes centred on their own natural widths
    // put the two headlines at unrelated x positions, which reads as a mistake.
    auto make_pane = [](bool lead, const Glib::ustring &title, const Glib::ustring &hint, const Glib::ustring &action) {
        auto *pane = Gtk::make_managed<Gtk::Box>(Gtk::ORIENTATION_VERTICAL, 8);
        pane->get_style_context()->add_class("chat-placeholder");
        if (lead) pane->get_style_context()->add_class("chat-placeholder-lead");
        pane->set_halign(Gtk::ALIGN_FILL);
        pane->set_valign(Gtk::ALIGN_CENTER);
        pane->set_size_request(-1, 150);

        auto *heading = Gtk::make_managed<Gtk::Label>(title);
        heading->get_style_context()->add_class("chat-placeholder-title");
        pane->pack_start(*heading, Gtk::PACK_SHRINK);

        auto *caption = Gtk::make_managed<Gtk::Label>(hint);
        caption->get_style_context()->add_class("chat-placeholder-hint");
        caption->set_line_wrap(true);
        caption->set_justify(Gtk::JUSTIFY_CENTER);
        caption->set_max_width_chars(56);
        pane->pack_start(*caption, Gtk::PACK_SHRINK);

        // Only the signed-out state offers an action, so the quiet pane has none -
        // building one here would be showing a button the real window hides.
        if (!action.empty()) {
            auto *button = Gtk::make_managed<Gtk::Button>(action);
            button->get_style_context()->add_class("suggested-action");
            button->set_halign(Gtk::ALIGN_CENTER);
            pane->pack_start(*button, Gtk::PACK_SHRINK);
        }

        return pane;
    };

    m_page.pack_start(*make_pane(true, "Not signed in", "Set a Discord token to load your conversations.", "Set Token"), Gtk::PACK_SHRINK);
    m_page.pack_start(*make_pane(false, "Nothing open", "Pick a conversation from the list.", ""), Gtk::PACK_SHRINK);
}

void StylebookWindow::BuildMessages() {
    AddSection("Messages");

    auto *messages = Gtk::make_managed<Gtk::Box>(Gtk::ORIENTATION_VERTICAL, 2);
    messages->get_style_context()->add_class("messages");
    messages->set_margin_bottom(14);

    messages->pack_start(*MakeMessage("olivia", "Today at 02:14", "the frame was not grabbable, and the size never came back"), Gtk::PACK_SHRINK);
    messages->pack_start(*MakeMessage("yuki", "Today at 02:15", "eight strips over the frame, begin_resize_drag on the press, cursor on the box's own window."), Gtk::PACK_SHRINK);
    messages->pack_start(*MakeMessage("sable", "Today at 02:15", "and the title strip lost its title"), Gtk::PACK_SHRINK);

    // A reaction row, in the same shape the client builds it. The glyphs are
    // UTF-8 byte escapes rather than literal emoji so the source file stays
    // pure ASCII and the compiler cannot be talked into a different codepage.
    auto *reactions = Gtk::make_managed<Gtk::Box>(Gtk::ORIENTATION_HORIZONTAL, 6);
    reactions->set_margin_start(64);
    reactions->set_margin_bottom(6);
    const std::string party = "\xF0\x9F\x8E\x89"; // party popper
    const std::string fire = "\xF0\x9F\x94\xA5";  // fire
    for (const auto &[emoji, count, reacted] : std::vector<std::tuple<std::string, std::string, bool>> {{party, "3", true}, {fire, "1", false}}) {
        auto *box = Gtk::make_managed<Gtk::EventBox>();
        box->get_style_context()->add_class("reaction-box");
        if (reacted) box->get_style_context()->add_class("reacted");
        auto *label = Gtk::make_managed<Gtk::Label>(emoji + "  " + count);
        label->get_style_context()->add_class("reaction-count");
        box->add(*label);
        reactions->pack_start(*box, Gtk::PACK_SHRINK);
    }
    messages->pack_start(*reactions, Gtk::PACK_SHRINK);

    messages->pack_start(*MakeMessage("olivia", "Today at 02:16", "ship it", true), Gtk::PACK_SHRINK);

    m_page.pack_start(*messages, Gtk::PACK_SHRINK);
}

Gtk::Box *StylebookWindow::MakeMessage(const Glib::ustring &author, const Glib::ustring &timestamp, const Glib::ustring &text, bool mentioned) {
    // The real message row is a horizontal box holding the avatar and a vertical
    // body; anything that shows message spacing has to have that shape to be
    // worth looking at.
    auto *row = Gtk::make_managed<Gtk::Box>(Gtk::ORIENTATION_HORIZONTAL, 12);
    row->get_style_context()->add_class("message-container");
    row->set_margin_start(14);
    row->set_margin_end(14);
    row->set_margin_top(4);
    row->set_margin_bottom(4);

    // A solid accent disc with nothing in it reads as a broken image, so the
    // stand-in avatar carries the author's initial the way a monogram does.
    auto *avatar = Gtk::make_managed<Gtk::Box>(Gtk::ORIENTATION_VERTICAL, 0);
    avatar->get_style_context()->add_class("stylebook-avatar");
    avatar->set_size_request(38, 38);
    avatar->set_valign(Gtk::ALIGN_START);
    avatar->set_halign(Gtk::ALIGN_START);
    auto *initial = Gtk::make_managed<Gtk::Label>(Glib::ustring(1, g_ascii_toupper(author[0])));
    initial->get_style_context()->add_class("stylebook-avatar-initial");
    initial->set_valign(Gtk::ALIGN_CENTER);
    initial->set_halign(Gtk::ALIGN_CENTER);
    avatar->pack_start(*initial, Gtk::PACK_EXPAND_WIDGET);

    auto *body = Gtk::make_managed<Gtk::Box>(Gtk::ORIENTATION_VERTICAL, 2);
    body->set_hexpand(true);
    body->set_valign(Gtk::ALIGN_START);

    auto *head = Gtk::make_managed<Gtk::Box>(Gtk::ORIENTATION_HORIZONTAL, 8);
    auto *name = MakeLabel(author);
    name->get_style_context()->add_class("message-container-author");
    auto *time = MakeLabel(timestamp);
    time->get_style_context()->add_class("message-container-timestamp");
    head->pack_start(*name, Gtk::PACK_SHRINK);
    head->pack_start(*time, Gtk::PACK_SHRINK);

    auto *line = MakeLabel(text);
    line->get_style_context()->add_class("message-text");
    line->set_line_wrap(true);
    line->set_xalign(0.0);
    if (mentioned) line->get_style_context()->add_class("mention");

    body->pack_start(*head, Gtk::PACK_SHRINK);
    body->pack_start(*line, Gtk::PACK_SHRINK);

    row->pack_start(*avatar, Gtk::PACK_SHRINK);
    row->pack_start(*body, Gtk::PACK_EXPAND_WIDGET);
    return row;
}

void StylebookWindow::BuildEmbed() {
    AddSection("Embeds");

    auto *embed = Gtk::make_managed<Gtk::Box>(Gtk::ORIENTATION_VERTICAL, 4);
    embed->get_style_context()->add_class("embed");
    embed->set_margin_bottom(14);
    embed->set_size_request(360, -1);

    auto *author = MakeLabel("abaddon");
    author->get_style_context()->add_class("embed-author");
    embed->pack_start(*author, Gtk::PACK_SHRINK);

    auto *title = MakeLabel("Frame work");
    title->get_style_context()->add_class("embed-title");
    embed->pack_start(*title, Gtk::PACK_SHRINK);

    auto *description = MakeLabel("A decorated GTK3 window has no pixels to grab on Windows.");
    description->get_style_context()->add_class("embed-description");
    embed->pack_start(*description, Gtk::PACK_SHRINK);

    auto *field_title = MakeLabel("Strips");
    field_title->get_style_context()->add_class("embed-field-title");
    embed->pack_start(*field_title, Gtk::PACK_SHRINK);

    auto *field_value = MakeLabel("six, five pixels wide");
    field_value->get_style_context()->add_class("embed-field-value");
    embed->pack_start(*field_value, Gtk::PACK_SHRINK);

    auto *footer = MakeLabel("ci/README.md");
    footer->get_style_context()->add_class("embed-footer");
    footer->set_margin_top(4);
    embed->pack_start(*footer, Gtk::PACK_SHRINK);

    m_page.pack_start(*embed, Gtk::PACK_SHRINK);
}

void StylebookWindow::BuildLists() {
    AddSection("Lists");

    auto &row = AddRow(18);

    auto *channels = Gtk::make_managed<Gtk::Box>(Gtk::ORIENTATION_VERTICAL, 0);
    channels->set_size_request(190, -1);
    auto *channels_caption = MakeLabel("CHANNELS");
    channels_caption->get_style_context()->add_class("stylebook-caption");
    channels->pack_start(*channels_caption, Gtk::PACK_SHRINK);

    auto *channel_list = Gtk::make_managed<Gtk::ListBox>();
    channel_list->get_style_context()->add_class("channel-list");
    channel_list->set_selection_mode(Gtk::SELECTION_SINGLE);
    channel_list->append(*MakeLabel("#  general"));
    channel_list->append(*MakeLabel("#  design"));
    channel_list->append(*MakeLabel("#  off-topic"));
    channel_list->select_row(*channel_list->get_row_at_index(0));
    channels->pack_start(*channel_list, Gtk::PACK_SHRINK);
    row.pack_start(*channels, Gtk::PACK_SHRINK);

    auto *members = Gtk::make_managed<Gtk::Box>(Gtk::ORIENTATION_VERTICAL, 0);
    members->set_size_request(170, -1);
    auto *members_caption = MakeLabel("ONLINE \xE2\x80\x94 3"); // em dash
    members_caption->get_style_context()->add_class("stylebook-caption");
    members->pack_start(*members_caption, Gtk::PACK_SHRINK);

    auto *member_list = Gtk::make_managed<Gtk::ListBox>();
    member_list->get_style_context()->add_class("member-list");
    member_list->set_selection_mode(Gtk::SELECTION_NONE);
    member_list->append(*MakeLabel("olivia"));
    member_list->append(*MakeLabel("yuki"));
    member_list->append(*MakeLabel("sable"));
    members->pack_start(*member_list, Gtk::PACK_SHRINK);
    row.pack_start(*members, Gtk::PACK_SHRINK);

    auto *voice = Gtk::make_managed<Gtk::Box>(Gtk::ORIENTATION_VERTICAL, 2);
    voice->get_style_context()->add_class("voice-info");
    voice->set_size_request(220, -1);
    voice->set_valign(Gtk::ALIGN_START);

    auto *status = MakeLabel("Voice connected");
    status->get_style_context()->add_class("voice-info-status");
    voice->pack_start(*status, Gtk::PACK_SHRINK);

    auto *location = MakeLabel("#general / VUURTH");
    location->get_style_context()->add_class("voice-info-location");
    voice->pack_start(*location, Gtk::PACK_SHRINK);

    voice->pack_start(*MakeButton("Disconnect"), Gtk::PACK_SHRINK);
    row.pack_start(*voice, Gtk::PACK_SHRINK);
}

void StylebookWindow::BuildInput() {
    AddSection("Composer");

    auto *composer = Gtk::make_managed<Gtk::Box>(Gtk::ORIENTATION_HORIZONTAL, 8);
    composer->get_style_context()->add_class("message-input");
    composer->set_margin_bottom(6);

    auto *entry = Gtk::make_managed<Gtk::Entry>();
    entry->set_placeholder_text("Message #general");
    entry->set_hexpand(true);
    entry->get_style_context()->add_class("flat");
    composer->pack_start(*entry, Gtk::PACK_EXPAND_WIDGET);

    auto *send = MakeButton("Send");
    send->get_style_context()->add_class("suggested-action");
    composer->pack_start(*send, Gtk::PACK_SHRINK);

    m_page.pack_start(*composer, Gtk::PACK_SHRINK);
}
