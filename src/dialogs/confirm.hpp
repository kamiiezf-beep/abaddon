#pragma once

#include <gtkmm/dialog.h>
#include <gtkmm/label.h>

class ConfirmDialog : public Gtk::Dialog {
public:
    ConfirmDialog(Gtk::Window &parent);
    void SetConfirmText(const Glib::ustring &text);
    void SetAcceptOnly(bool accept_only);

    // A single-button message drawn in the same frame as every other dialog:
    // title strip, wrapped text, one button. Gtk::MessageDialog with header bars
    // enabled draws no title at all, so its message floated in an unlabelled
    // box with a full-width OK pill under it.
    static void ShowMessage(Gtk::Window &parent, const Glib::ustring &title, const Glib::ustring &text);

protected:
    Gtk::Label m_label;
    Gtk::Box m_layout;
    Gtk::Button m_ok;
    Gtk::Button m_cancel;
    Gtk::ButtonBox m_bbox;
};
