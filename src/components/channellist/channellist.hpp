#pragma once
#include <gtkmm/box.h>
#include <gtkmm/paned.h>
#include <gtkmm/stack.h>
#include "channellisttree.hpp"
#include "classic/guildlist.hpp"
#include "discord/snowflake.hpp"
#include "components/panestate.hpp"
#include "state.hpp"

// Contains the actual ChannelListTree and the classic listing if enabled
class ChannelList : public Gtk::HBox {
    // have to proxy public and signals to underlying tree... ew!!!
public:
    ChannelList();

    void UpdateListing();
    void SetActiveChannel(Snowflake id, bool expand_to);

    // Whether the listing has anything in it. The pane uses this to decide
    // between "no servers yet" and a list, which are different answers to the
    // same question and used to look identical.
    [[nodiscard]] bool IsEmpty() const;

    // The pane's three non-list states. Same four facts the chat column is told,
    // read at the same moment, so the two panes cannot disagree about whether the
    // client is connected.
    void UpdatePlaceholder(bool discord_started, bool discord_ready, bool token_rejected);

    // channel list should be populated when this is called
    void UseExpansionState(const ExpansionStateRoot &state);
    ExpansionStateRoot GetExpansionState() const;

    void UsePanedHack(Gtk::Paned &paned);

    void SetClassic(bool value);

private:
    void ConnectSignals();

    ChannelListTree m_tree;

    // A stack rather than a bare child: a list with nothing in it and a list that
    // has not arrived are two different silences, and one of them gets words.
    Gtk::Stack m_stack;
    PaneState m_state;

    Gtk::ScrolledWindow m_guilds_scroll;
    GuildList m_guilds;

    bool m_is_classic = false;

public:
    using type_signal_action_channel_item_select = sigc::signal<void, Snowflake>;
    using type_signal_action_guild_leave = sigc::signal<void, Snowflake>;
    using type_signal_action_guild_settings = sigc::signal<void, Snowflake>;
    // The retry on the error state. The pane cannot connect to Discord itself -
    // it does not own the client - so it asks.
    using type_signal_action_connect = sigc::signal<void>;

#ifdef WITH_LIBHANDY
    using type_signal_action_open_new_tab = sigc::signal<void, Snowflake>;
    type_signal_action_open_new_tab signal_action_open_new_tab();
#endif

#ifdef WITH_VOICE
    using type_signal_action_join_voice_channel = sigc::signal<void, Snowflake>;
    using type_signal_action_disconnect_voice = sigc::signal<void>;

    type_signal_action_join_voice_channel signal_action_join_voice_channel();
    type_signal_action_disconnect_voice signal_action_disconnect_voice();
#endif

    type_signal_action_channel_item_select signal_action_channel_item_select();
    type_signal_action_guild_leave signal_action_guild_leave();
    type_signal_action_guild_settings signal_action_guild_settings();
    type_signal_action_connect signal_action_connect();

private:
    type_signal_action_channel_item_select m_signal_action_channel_item_select;
    type_signal_action_guild_leave m_signal_action_guild_leave;
    type_signal_action_guild_settings m_signal_action_guild_settings;
    type_signal_action_connect m_signal_action_connect;

#ifdef WITH_LIBHANDY
    type_signal_action_open_new_tab m_signal_action_open_new_tab;
#endif

#ifdef WITH_VOICE
    type_signal_action_join_voice_channel m_signal_action_join_voice_channel;
    type_signal_action_disconnect_voice m_signal_action_disconnect_voice;
#endif
};
