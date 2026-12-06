#include "token.hpp"

#include <gtkmm/button.h>

#include <algorithm>

std::string trim(const std::string &str) {
    const auto first = str.find_first_not_of(" \t\r\n");
    if (first == std::string::npos) return str;
    const auto last = str.find_last_not_of(" \t\r\n");
    return str.substr(first, last - first + 1);
}

TokenDialog::TokenDialog(Gtk::Window &parent)
    : Gtk::Dialog("Set Token", parent, true)
    , m_layout(Gtk::ORIENTATION_VERTICAL, 6)
    , m_title("Sign in to Discord")
    , m_description("Abaddon signs in with a user token, not a password. It is stored in the settings file on this machine and used for every launch.")
    , m_field_label("Token")
    , m_reveal("Show token") {
    get_style_context()->add_class("app-window");
    get_style_context()->add_class("app-popup");
    get_style_context()->add_class("token-dialog");

    // Wide enough for the two sentences and no wider: a dialog that fills the
    // screen for a single field reads as a form, not as one decision.
    set_default_size(440, -1);
    set_resizable(false);

    m_title.set_halign(Gtk::ALIGN_START);
    m_title.get_style_context()->add_class("dialog-title");

    m_description.set_halign(Gtk::ALIGN_START);
    m_description.set_line_wrap(true);
    m_description.set_max_width_chars(52);
    m_description.get_style_context()->add_class("dialog-description");

    m_field_label.set_halign(Gtk::ALIGN_START);
    m_field_label.set_margin_top(8);
    m_field_label.get_style_context()->add_class("dialog-label");

    m_entry.set_input_purpose(Gtk::INPUT_PURPOSE_PASSWORD);
    m_entry.set_visibility(false);
    m_entry.set_hexpand(true);
    m_entry.set_placeholder_text("Paste your token");
    m_entry.set_activates_default(true);

    m_reveal.set_margin_top(2);
    m_reveal.signal_toggled().connect([this]() {
        m_entry.set_visibility(m_reveal.get_active());
    });

    m_layout.pack_start(m_title, Gtk::PACK_SHRINK);
    m_layout.pack_start(m_description, Gtk::PACK_SHRINK);
    m_layout.pack_start(m_field_label, Gtk::PACK_SHRINK);
    m_layout.pack_start(m_entry, Gtk::PACK_SHRINK);
    m_layout.pack_start(m_reveal, Gtk::PACK_SHRINK);
    m_layout.set_margin_start(20);
    m_layout.set_margin_end(20);
    m_layout.set_margin_top(18);
    m_layout.set_margin_bottom(6);
    get_content_area()->add(m_layout);

    // The buttons live in the dialog's action area, which GTK aligns to the end,
    // instead of a box packed by hand - that box sat at the left edge under an
    // entry that ended at the right one.
    auto *cancel = add_button("Cancel", Gtk::RESPONSE_CANCEL);
    auto *set = add_button("Set Token", Gtk::RESPONSE_OK);
    set->get_style_context()->add_class("suggested-action");
    cancel->get_style_context()->add_class("flat");
    set_default_response(Gtk::RESPONSE_OK);

    // Nothing to save is worse than a disabled button: an empty token is a
    // connection attempt that can only fail, and it fails with a modal.
    set->set_sensitive(false);
    m_entry.signal_changed().connect([this, set]() {
        set->set_sensitive(!trim(m_entry.get_text()).empty());
    });

    signal_response().connect([this](int response) {
        if (response == Gtk::RESPONSE_OK) m_token = trim(m_entry.get_text());
    });

    show_all_children();
}

std::string TokenDialog::GetToken() {
    return m_token;
}
