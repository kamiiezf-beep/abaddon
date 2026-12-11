#include "panestate.hpp"

namespace {
// Each name is reached by a literal so the theme suite can see it, and every
// branch removes the other two before it adds its own - a stale class from the
// previous state would leave the sheet deciding between two answers.
void RemoveKindClass(const Glib::RefPtr<Gtk::StyleContext> &ctx, PaneStateKind kind) {
    switch (kind) {
        case PaneStateKind::Loading:
            ctx->remove_class("pane-state-loading");
            break;
        case PaneStateKind::Error:
            ctx->remove_class("pane-state-error");
            break;
        case PaneStateKind::Empty:
        default:
            ctx->remove_class("pane-state-empty");
            break;
    }
}

void AddKindClass(const Glib::RefPtr<Gtk::StyleContext> &ctx, PaneStateKind kind) {
    switch (kind) {
        case PaneStateKind::Loading:
            ctx->add_class("pane-state-loading");
            break;
        case PaneStateKind::Error:
            ctx->add_class("pane-state-error");
            break;
        case PaneStateKind::Empty:
        default:
            ctx->add_class("pane-state-empty");
            break;
    }
}
} // namespace

void ApplyPaneStateClass(const Glib::RefPtr<Gtk::StyleContext> &ctx, PaneStateKind kind) {
    RemoveKindClass(ctx, PaneStateKind::Empty);
    RemoveKindClass(ctx, PaneStateKind::Loading);
    RemoveKindClass(ctx, PaneStateKind::Error);
    AddKindClass(ctx, kind);
}

PaneState::PaneState() {
    get_style_context()->add_class("pane-state");
    set_orientation(Gtk::ORIENTATION_VERTICAL);
    set_halign(Gtk::ALIGN_CENTER);
    set_valign(Gtk::ALIGN_CENTER);
    set_hexpand(true);
    set_vexpand(true);
    set_spacing(6);
    // A state is a caption in the middle of a pane, not a wall of text. The inset
    // keeps it off the pane edges when the pane is narrow.
    set_margin_start(12);
    set_margin_end(12);

    m_title = Gtk::manage(new Gtk::Label);
    m_title->get_style_context()->add_class("pane-state-title");
    m_title->set_line_wrap(true);
    m_title->set_justify(Gtk::JUSTIFY_CENTER);
    m_title->set_max_width_chars(40);

    m_hint = Gtk::manage(new Gtk::Label);
    m_hint->get_style_context()->add_class("pane-state-hint");
    m_hint->set_line_wrap(true);
    m_hint->set_justify(Gtk::JUSTIFY_CENTER);
    // Wide enough that the longest of these sentences lands on one line at the
    // default pane width, so the caption does not read as a ragged block under a
    // centred headline - the same measure the chat placeholder settled on.
    m_hint->set_max_width_chars(36);

    m_action = Gtk::manage(new Gtk::Button);
    m_action->get_style_context()->add_class("pane-state-action");
    m_action->get_style_context()->add_class("suggested-action");
    m_action->set_halign(Gtk::ALIGN_CENTER);
    m_action->set_valign(Gtk::ALIGN_CENTER);
    m_action->set_margin_top(10);
    m_action->signal_clicked().connect([this]() { m_signal_action.emit(); });

    // Show/hide here is a decision, not a default. show_all() - which every
    // container above this one calls while building - re-shows every descendant
    // that has not opted out, and that is how an action button with no label was
    // drawn as a small blank pill under an empty state that offers no action. The
    // hint opts out for the same reason: a state with no sentence has no line.
    m_hint->set_no_show_all(true);
    m_action->set_no_show_all(true);

    add(*m_title);
    add(*m_hint);
    add(*m_action);

    m_title->show();
    m_hint->show();
    m_action->hide();

    ApplyPaneStateClass(get_style_context(), m_kind);
}

void PaneState::SetState(PaneStateKind kind, const Glib::ustring &title, const Glib::ustring &hint) {
    if (m_kind != kind) {
        m_kind = kind;
        ApplyPaneStateClass(get_style_context(), m_kind);
    }

    m_title->set_text(title);
    m_hint->set_text(hint);
    m_hint->set_visible(!hint.empty());
}

void PaneState::SetAction(const Glib::ustring &label) {
    m_action->set_label(label);
    m_action->show();
}

void PaneState::HideAction() {
    m_action->hide();
}

sigc::signal<void> &PaneState::signal_action() {
    return m_signal_action;
}
