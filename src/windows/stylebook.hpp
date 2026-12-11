#pragma once

#include <gtkmm/box.h>
#include <gtkmm/headerbar.h>
#include <gtkmm/scrolledwindow.h>
#include <gtkmm/window.h>

#include <memory>
#include <vector>

// A window that shows the theme without a Discord connection. The application
// is a client: with no token there is one empty state and nothing else, so a
// colour, a radius or a hover state that looks wrong in the channel list cannot
// be seen at all. This builds a page out of the same style classes the real
// widgets carry - channel-list, member-list, message-container, embed,
// message-input - so what it shows is what the client draws, not a mock-up of
// it.
class StylebookWindow : public Gtk::Window {
public:
    StylebookWindow();

private:
    void AddSection(const Glib::ustring &title);
    Gtk::Box &AddRow(int spacing = 10);
    Gtk::Box &AddColumn(int spacing = 6);

    void BuildType();
    void BuildButtons();
    void BuildControls();
    void BuildRail();
    void BuildPlaceholder();
    void BuildStates();
    void BuildMessages();
    void BuildEmbed();
    void BuildLists();
    void BuildInput();

    // Declared on the class rather than kept in the translation unit: the class
    // list wants it too, and an anonymous-namespace helper cannot be seen there.
    Gtk::Box *MakeMessage(const Glib::ustring &author, const Glib::ustring &timestamp, const Glib::ustring &text, bool mentioned = false);

    Gtk::HeaderBar m_header;
    Gtk::ScrolledWindow m_scroll;
    Gtk::Box m_page;

    // Rows are owned here because AddRow hands back a reference into the page
    // and the page is built after the class is constructed.
    std::vector<std::unique_ptr<Gtk::Box>> m_boxes;
};
