#include "confirm.hpp"

ConfirmDialog::ConfirmDialog(Gtk::Window &parent)
    : Gtk::Dialog("Confirm", parent, true)
    , m_layout(Gtk::ORIENTATION_VERTICAL)
    , m_ok("OK")
    , m_cancel("Cancel")
    , m_bbox(Gtk::ORIENTATION_HORIZONTAL) {
    set_default_size(360, -1);
    get_style_context()->add_class("app-window");
    get_style_context()->add_class("app-popup");

    m_label.set_text("Are you sure?");
    // Without a wrap width a long message makes the dialog as wide as the text,
    // which on this window meant a 900px bar for one sentence. width_chars and
    // max_width_chars are both set so the label reports the same natural size
    // in both passes of GTK's height-for-width; with only one of them the
    // dialog comes back several hundred pixels taller than its contents.
    m_label.set_line_wrap(true);
    m_label.set_width_chars(48);
    m_label.set_max_width_chars(48);
    m_label.set_xalign(0.0f);
    m_label.set_valign(Gtk::ALIGN_START);

    m_layout.set_valign(Gtk::ALIGN_START);
    m_layout.set_margin_top(14);
    m_layout.set_margin_bottom(14);
    m_layout.set_margin_start(16);
    m_layout.set_margin_end(16);
    m_layout.set_spacing(14);

    m_ok.signal_clicked().connect([&]() {
        response(Gtk::RESPONSE_OK);
    });

    m_cancel.signal_clicked().connect([&]() {
        response(Gtk::RESPONSE_CANCEL);
    });

    m_bbox.pack_start(m_ok, Gtk::PACK_SHRINK);
    m_bbox.pack_start(m_cancel, Gtk::PACK_SHRINK);
    m_bbox.set_layout(Gtk::BUTTONBOX_END);

    m_layout.add(m_label);
    m_layout.add(m_bbox);
    get_content_area()->add(m_layout);

    show_all_children();
}

void ConfirmDialog::SetConfirmText(const Glib::ustring &text) {
    m_label.set_text(text);
}

void ConfirmDialog::SetAcceptOnly(bool accept_only) {
    m_cancel.set_visible(!accept_only);
}

void ConfirmDialog::ShowMessage(Gtk::Window &parent, const Glib::ustring &title, const Glib::ustring &text) {
    ConfirmDialog dlg(parent);
    dlg.set_title(title);
    dlg.SetConfirmText(text);
    dlg.SetAcceptOnly(true);
    dlg.set_position(Gtk::WIN_POS_CENTER_ON_PARENT);
    dlg.run();
}
