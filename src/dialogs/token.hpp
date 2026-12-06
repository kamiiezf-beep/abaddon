#pragma once

#include <gtkmm/checkbutton.h>
#include <gtkmm/dialog.h>
#include <gtkmm/entry.h>
#include <gtkmm/label.h>

class TokenDialog : public Gtk::Dialog {
public:
    TokenDialog(Gtk::Window &parent);
    std::string GetToken();

protected:
    Gtk::Box m_layout;
    Gtk::Label m_title;
    Gtk::Label m_description;
    Gtk::Label m_field_label;
    Gtk::Entry m_entry;
    Gtk::CheckButton m_reveal;

private:
    std::string m_token;
};
