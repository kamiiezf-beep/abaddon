#pragma once

#include <gtkmm/box.h>
#include <gtkmm/button.h>
#include <gtkmm/label.h>

// The three states a list can be in that are not "a list".
//
// Every list in the client can be empty, can be waiting for data, and can have
// failed to get it, and before this each one said so differently or not at all:
// the message column had a centred placeholder, the channel list was a bare
// rectangle, and the member pane was an empty scrolled window that looked
// identical whether the channel had no members or the guild had not loaded.
//
// The kind is carried as a style class (pane-state-empty / -loading / -error)
// rather than as a parameter to a drawing call, so the sheet decides what each
// one looks like and this file decides nothing about colour.
enum class PaneStateKind {
    Empty,
    Loading,
    Error,
};

// Applies the style class for a state to any style context.
//
// The chat column already owns its own placeholder widget and keeps it, because
// it has an action button and a lead variant the panes do not need. What it does
// not keep is a second copy of the three names: it wears the same classes through
// here. One place spells them, one family of rules styles them.
//
// The classes are added as literals inside that one place rather than built from
// the enum, because themes/tests/theme.test.mjs reads add_class("...") calls out
// of the source to prove that every class a sheet styles still exists. A name
// assembled at run time is invisible to that check, which is how a renamed class
// survives a full green run and then renders as bare text.
void ApplyPaneStateClass(const Glib::RefPtr<Gtk::StyleContext> &ctx, PaneStateKind kind);

class PaneState : public Gtk::Box {
public:
    PaneState();

    // Sets the words and the class. The action button is hidden here and stays
    // hidden until a caller gives it a label: an empty state with a button that
    // does nothing is worse than one with no button at all.
    void SetState(PaneStateKind kind, const Glib::ustring &title, const Glib::ustring &hint);
    void SetAction(const Glib::ustring &label);
    void HideAction();

    sigc::signal<void> &signal_action();

private:
    Gtk::Label *m_title;
    Gtk::Label *m_hint;
    Gtk::Button *m_action;
    PaneStateKind m_kind = PaneStateKind::Empty;

    sigc::signal<void> m_signal_action;
};
