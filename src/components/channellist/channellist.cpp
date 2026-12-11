#include "channellist.hpp"

#include "abaddon.hpp"

ChannelList::ChannelList() {
    get_style_context()->add_class("channel-browser-pane");

    ConnectSignals();

    m_guilds.set_halign(Gtk::ALIGN_START);

    m_guilds_scroll.get_style_context()->add_class("guild-list-scroll");
    m_guilds_scroll.set_policy(Gtk::POLICY_NEVER, Gtk::POLICY_AUTOMATIC);

    m_guilds.signal_guild_selected().connect([this](Snowflake guild_id) {
        m_tree.SetSelectedGuild(guild_id);
    });

    m_guilds.signal_dms_selected().connect([this]() {
        m_tree.SetSelectedDMs();
    });

    m_guilds.show();
    m_tree.show();
    m_guilds_scroll.add(m_guilds);
    pack_start(m_guilds_scroll, false, false); // only take the space it needs
    m_stack.add(m_tree, "list");
    m_stack.add(m_state, "state");
    m_stack.set_visible_child(m_tree);
    m_stack.set_vexpand(true);
    m_stack.show();
    pack_start(m_stack, true, true); // use all the remaining space

    m_state.signal_action().connect([this]() { m_signal_action_connect.emit(); });
}

bool ChannelList::IsEmpty() const {
    return m_tree.IsEmpty();
}

void ChannelList::UpdatePlaceholder(bool discord_started, bool discord_ready, bool token_rejected) {
    if (discord_ready && !IsEmpty()) {
        // The only state that is not a state: there is a list, so show it.
        m_stack.set_visible_child(m_tree);
        return;
    }

    if (discord_started && !discord_ready) {
        m_state.SetState(PaneStateKind::Loading, "Connecting to Discord", "Your servers and channels will appear in a moment.");
        m_state.HideAction();
    } else if (token_rejected) {
        m_state.SetState(PaneStateKind::Error, "Token rejected", "Discord did not accept this token. Set a new one.");
        m_state.SetAction("Retry connection");
    } else if (discord_ready) {
        m_state.SetState(PaneStateKind::Empty, "No servers", "Join a server and its channels will be listed here.");
        m_state.HideAction();
    } else {
        m_state.SetState(PaneStateKind::Empty, "Not signed in", "Set a Discord token to load your servers.");
        m_state.HideAction();
    }

    m_state.show();
    m_stack.set_visible_child(m_state);
}

void ChannelList::UpdateListing() {
    m_tree.UpdateListing();
    if (m_is_classic) m_guilds.UpdateListing();
}

void ChannelList::SetActiveChannel(Snowflake id, bool expand_to) {
    if (Abaddon::Get().GetSettings().ClassicChangeGuildOnOpen) {
        if (const auto channel = Abaddon::Get().GetDiscordClient().GetChannel(id); channel.has_value() && channel->GuildID.has_value()) {
            m_tree.SetSelectedGuild(*channel->GuildID);
        } else {
            m_tree.SetSelectedDMs();
        }
    }

    m_tree.SetActiveChannel(id, expand_to);
}

void ChannelList::UseExpansionState(const ExpansionStateRoot &state) {
    m_tree.UseExpansionState(state);
}

ExpansionStateRoot ChannelList::GetExpansionState() const {
    return m_tree.GetExpansionState();
}

void ChannelList::UsePanedHack(Gtk::Paned &paned) {
    m_tree.UsePanedHack(paned);
}

void ChannelList::SetClassic(bool value) {
    m_is_classic = value;
    m_tree.SetClassic(value);
    m_guilds_scroll.set_visible(value);
}

void ChannelList::ConnectSignals() {
    // TODO: if these all just travel upwards to the singleton then get rid of them but mayeb they dont

#ifdef WITH_LIBHANDY
    m_tree.signal_action_open_new_tab().connect([this](Snowflake id) {
        m_signal_action_open_new_tab.emit(id);
    });
#endif

#ifdef WITH_VOICE
    m_tree.signal_action_join_voice_channel().connect([this](Snowflake id) {
        m_signal_action_join_voice_channel.emit(id);
    });

    m_tree.signal_action_disconnect_voice().connect([this]() {
        m_signal_action_disconnect_voice.emit();
    });
#endif

    m_tree.signal_action_channel_item_select().connect([this](Snowflake id) {
        m_signal_action_channel_item_select.emit(id);
    });

    m_tree.signal_action_guild_leave().connect([this](Snowflake id) {
        m_signal_action_guild_leave.emit(id);
    });

    m_tree.signal_action_guild_settings().connect([this](Snowflake id) {
        m_signal_action_guild_settings.emit(id);
    });

    m_guilds.signal_action_guild_leave().connect([this](Snowflake id) {
        m_signal_action_guild_leave.emit(id);
    });

    m_guilds.signal_action_guild_settings().connect([this](Snowflake id) {
        m_signal_action_guild_settings.emit(id);
    });
}

#ifdef WITH_LIBHANDY
ChannelList::type_signal_action_open_new_tab ChannelList::signal_action_open_new_tab() {
    return m_signal_action_open_new_tab;
}
#endif

#ifdef WITH_VOICE
ChannelList::type_signal_action_join_voice_channel ChannelList::signal_action_join_voice_channel() {
    return m_signal_action_join_voice_channel;
}

ChannelList::type_signal_action_disconnect_voice ChannelList::signal_action_disconnect_voice() {
    return m_signal_action_disconnect_voice;
}
#endif

ChannelList::type_signal_action_channel_item_select ChannelList::signal_action_channel_item_select() {
    return m_signal_action_channel_item_select;
}

ChannelList::type_signal_action_guild_leave ChannelList::signal_action_guild_leave() {
    return m_signal_action_guild_leave;
}

ChannelList::type_signal_action_guild_settings ChannelList::signal_action_guild_settings() {
    return m_signal_action_guild_settings;
}
ChannelList::type_signal_action_connect ChannelList::signal_action_connect() {
    return m_signal_action_connect;
}
