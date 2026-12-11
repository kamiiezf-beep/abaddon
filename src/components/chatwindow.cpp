#include "chatwindow.hpp"
#include "abaddon.hpp"
#include "chatinputindicator.hpp"
#include "ratelimitindicator.hpp"
#include "chatinput.hpp"
#include "chatlist.hpp"
#include "constants.hpp"
#include "panestate.hpp"
#include <gtkmm/button.h>
#ifdef WITH_LIBHANDY
#include "channeltabswitcherhandy.hpp"
#endif

ChatWindow::ChatWindow() {
    auto &discord = Abaddon::Get().GetDiscordClient();
    discord.signal_message_send_fail().connect(sigc::mem_fun(*this, &ChatWindow::OnMessageSendFail));

    m_main = Gtk::manage(new Gtk::Box(Gtk::ORIENTATION_VERTICAL));
    m_chat = Gtk::manage(new ChatList);
    m_input = Gtk::manage(new ChatInput);
    m_input_indicator = Gtk::manage(new ChatInputIndicator);
    m_rate_limit_indicator = Gtk::manage(new RateLimitIndicator);
    m_meta = Gtk::manage(new Gtk::Box(Gtk::ORIENTATION_HORIZONTAL));

#ifdef WITH_LIBHANDY
    m_tab_switcher = Gtk::make_managed<ChannelTabSwitcherHandy>();
    m_tab_switcher->signal_channel_switched_to().connect([this](Snowflake id) {
        m_signal_action_channel_click.emit(id, false);
    });
#endif

    m_rate_limit_indicator->set_margin_end(5);
    m_rate_limit_indicator->set_hexpand(true);
    m_rate_limit_indicator->set_halign(Gtk::ALIGN_END);
    m_rate_limit_indicator->set_valign(Gtk::ALIGN_END);
    m_rate_limit_indicator->show();

    m_input_indicator->set_halign(Gtk::ALIGN_START);
    m_input_indicator->set_valign(Gtk::ALIGN_END);
    m_input_indicator->show();

    m_main->get_style_context()->add_class("messages");

    m_main->set_hexpand(true);
    m_main->set_vexpand(true);

    m_topic.get_style_context()->add_class("channel-topic");
    m_topic.add(m_topic_text);
    m_topic_text.set_halign(Gtk::ALIGN_START);
    m_topic_text.show();

    m_input->set_valign(Gtk::ALIGN_END);

    m_input->signal_submit().connect(sigc::mem_fun(*this, &ChatWindow::OnInputSubmit));
    m_input->signal_escape().connect([this]() {
        if (m_is_replying) StopReplying();
        if (m_is_editing) StopEditing();
    });
    m_input->signal_key_press_event().connect(sigc::mem_fun(*this, &ChatWindow::OnKeyPressEvent), false);
    m_input->show();

    m_completer.SetBuffer(m_input->GetBuffer());
    m_completer.SetGetChannelID([this]() {
        return m_active_channel;
    });

    m_completer.SetGetRecentAuthors([this]() {
        return m_chat->GetRecentAuthors();
    });

    m_completer.show();

    m_chat->signal_action_channel_click().connect([this](Snowflake id) {
        m_signal_action_channel_click.emit(id, true);
    });
    m_chat->signal_action_chat_load_history().connect([this](Snowflake id) {
        m_signal_action_chat_load_history.emit(id);
    });
    m_chat->signal_action_insert_mention().connect([this](Snowflake id) {
        // lowkey gross
        m_signal_action_insert_mention.emit(id);
    });
    m_chat->signal_action_message_edit().connect([this](Snowflake channel_id, Snowflake message_id) {
        m_signal_action_message_edit.emit(channel_id, message_id);
    });
    m_chat->signal_action_reaction_add().connect([this](Snowflake id, const Glib::ustring &param) {
        m_signal_action_reaction_add.emit(id, param);
    });
    m_chat->signal_action_reaction_remove().connect([this](Snowflake id, const Glib::ustring &param) {
        m_signal_action_reaction_remove.emit(id, param);
    });
    m_chat->signal_action_reply_to().connect([this](Snowflake id) {
        StartReplying(id);
    });
    m_chat->show();

    m_meta->set_hexpand(true);
    m_meta->set_halign(Gtk::ALIGN_FILL);
    m_meta->show();

    m_meta->add(*m_input_indicator);
    m_meta->add(*m_rate_limit_indicator);
    // m_scroll->add(*m_list);
#ifdef WITH_LIBHANDY
    m_main->add(*m_tab_switcher);
    m_tab_switcher->show();
#endif
    m_main->add(m_topic);
    m_main->add(*m_chat);
    m_main->add(m_completer);
    m_main->add(*m_input);
    m_main->add(*m_meta);
    m_main->add(m_progress);

    m_progress.signal_start().connect([this]() {
        m_progress.show();
    });

    m_progress.signal_stop().connect([this]() {
        m_progress.hide();
    });

    m_main->show();

    // Upstream puts the chat column on screen whether or not anything is open in
    // it, so a window with no channel is a black rectangle with a composer at the
    // bottom and no hint about why. The stack gives that column something to hide
    // behind: the placeholder until SetActiveChannel() has a channel to show.
    m_root = Gtk::manage(new Gtk::Stack);
    m_placeholder = Gtk::manage(new Gtk::Box(Gtk::ORIENTATION_VERTICAL));

    m_placeholder->get_style_context()->add_class("chat-placeholder");
    m_placeholder->set_halign(Gtk::ALIGN_CENTER);
    m_placeholder->set_valign(Gtk::ALIGN_CENTER);
    m_placeholder->set_hexpand(true);
    m_placeholder->set_vexpand(true);
    m_placeholder->set_spacing(8);

    auto *placeholder_title = Gtk::manage(new Gtk::Label("Nothing open"));
    placeholder_title->get_style_context()->add_class("chat-placeholder-title");

    auto *placeholder_hint = Gtk::manage(new Gtk::Label("Pick a conversation from the list."));
    placeholder_hint->get_style_context()->add_class("chat-placeholder-hint");
    placeholder_hint->set_line_wrap(true);
    placeholder_hint->set_justify(Gtk::JUSTIFY_CENTER);
    // The measure is wide enough that the longest of the four sentences lands on
    // one line. At 46 it wrapped into a full line and a three-word orphan, which
    // under a centred headline reads as a ragged block rather than a caption.
    placeholder_hint->set_max_width_chars(56);

    // The only thing a window with nothing in it can usefully offer is the one
    // action that fills it. Before this the empty state named the File menu and
    // left the reader to find it.
    auto *placeholder_action = Gtk::manage(new Gtk::Button("Connect to Discord"));
    placeholder_action->get_style_context()->add_class("suggested-action");
    placeholder_action->set_halign(Gtk::ALIGN_CENTER);
    placeholder_action->set_margin_top(12);
    placeholder_action->signal_clicked().connect([this]() {
        if (m_placeholder_action_wants_token) {
            m_signal_action_set_token.emit();
        } else {
            m_signal_action_connect.emit();
        }
    });

    m_placeholder_title = placeholder_title;
    m_placeholder_hint = placeholder_hint;
    m_placeholder_action = placeholder_action;

    m_placeholder->add(*placeholder_title);
    m_placeholder->add(*placeholder_hint);
    m_placeholder->add(*placeholder_action);
    placeholder_title->show();
    placeholder_hint->show();
    placeholder_action->show();
    m_placeholder->show();

    m_root->set_hexpand(true);
    m_root->set_vexpand(true);
    m_root->add(*m_main);
    m_root->add(*m_placeholder);
    m_root->set_visible_child(*m_placeholder);
    m_root->show();
}

Gtk::Widget *ChatWindow::GetRoot() const {
    return m_root;
}

void ChatWindow::Clear() {
    m_chat->Clear();
    // Nothing is open now, which is what the placeholder says. The active
    // channel is reset with it so callers that ask "is a conversation open"
    // (MainWindow::UpdateMembersPaneVisibility, for one) get a truthful answer.
    m_active_channel = Snowflake::Invalid;
    m_root->set_visible_child(*m_placeholder);
}

void ChatWindow::UpdatePlaceholder(bool discord_started, bool discord_ready, bool has_token, bool token_rejected) {
    // Signed out is the first thing a new install ever shows and the only state
    // that offers an action, so it gets the larger headline. Everything else is
    // a state the reader drove to and gets the quiet one.
    const bool lead = !discord_started && !discord_ready;
    auto ctx = m_placeholder->get_style_context();
    if (lead) {
        ctx->add_class("chat-placeholder-lead");
    } else {
        ctx->remove_class("chat-placeholder-lead");
    }

    m_placeholder_action_wants_token = false;

    // The same three class names the channel and member panes use, so one family
    // of rules styles all three lists. A list that is waiting and a list that is
    // empty are different answers, and the sheet has to be able to say so without
    // knowing which pane it is looking at. The names are spelled once, in
    // panestate.cpp, and worn through ApplyPaneStateClass.
    const auto mark_state = [ctx](PaneStateKind kind) {
        ApplyPaneStateClass(ctx, kind);
    };

    if (discord_started && !discord_ready) {
        mark_state(PaneStateKind::Loading);
        m_placeholder_title->set_text("Connecting to Discord");
        m_placeholder_hint->set_text("This takes a few seconds.");
        m_placeholder_action->hide();
    } else if (discord_ready) {
        mark_state(PaneStateKind::Empty);
        m_placeholder_title->set_text("Nothing open");
        m_placeholder_hint->set_text("Pick a conversation from the list.");
        m_placeholder_action->hide();
    } else if (!has_token) {
        mark_state(PaneStateKind::Empty);
        // "Pick a conversation from the list" over an empty list is the kind of
        // small lie that makes a window feel broken. Signed out has its own words
        // and its own one action.
        m_placeholder_title->set_text("Not signed in");
        m_placeholder_hint->set_text("Set a Discord token to load your conversations.");
        m_placeholder_action->set_label("Set Token");
        m_placeholder_action->show();
        m_placeholder_action_wants_token = true;
    } else if (token_rejected) {
        mark_state(PaneStateKind::Error);
        // The dialog says "Discord rejected your token. Set a new one from the
        // Discord menu." and the window behind it said "Your token is saved.
        // Connect to load your conversations." over a Connect button - the
        // opposite instruction, and pressing it reproduced the rejection. A saved
        // token that Discord will not take is not a connection that is waiting to
        // happen, and the only useful thing the window can offer is the fix.
        m_placeholder_title->set_text("Token rejected");
        m_placeholder_hint->set_text("Discord did not accept this token. Set a new one.");
        m_placeholder_action->set_label("Set Token");
        m_placeholder_action->show();
        m_placeholder_action_wants_token = true;
    } else {
        mark_state(PaneStateKind::Empty);
        // A saved token is a sign-in. Saying "not signed in" to someone whose
        // token is on disk and merely unconnected is a small lie in the one place
        // a returning reader looks, and the hint under it repeated the button's
        // own label - a hint that echoes the control explains nothing.
        m_placeholder_title->set_text("Not connected");
        m_placeholder_hint->set_text("Your token is saved. Connect to load your conversations.");
        m_placeholder_action->set_label("Connect");
        m_placeholder_action->show();
    }
}

void ChatWindow::SetMessages(const std::vector<Message> &msgs) {
    m_chat->SetMessages(msgs.begin(), msgs.end());
}

void ChatWindow::SetActiveChannel(Snowflake id) {
    m_active_channel = id;
    m_chat->SetActiveChannel(id);
    m_input->SetActiveChannel(id);
    m_input_indicator->SetActiveChannel(id);
    m_rate_limit_indicator->SetActiveChannel(id);
    if (m_is_replying) StopReplying();
    if (m_is_editing) StopEditing();

    m_root->set_visible_child(*m_main);

#ifdef WITH_LIBHANDY
    m_tab_switcher->ReplaceActiveTab(id);
#endif
}

void ChatWindow::AddNewMessage(const Message &data) {
    m_chat->ProcessNewMessage(data, false);
}

void ChatWindow::DeleteMessage(Snowflake id) {
    m_chat->DeleteMessage(id);
}

void ChatWindow::UpdateMessage(Snowflake id) {
    m_chat->RefetchMessage(id);
}

void ChatWindow::AddNewHistory(const std::vector<Message> &msgs) {
    m_chat->PrependMessages(msgs.crbegin(), msgs.crend());
}

void ChatWindow::InsertChatInput(const std::string &text) {
    m_input->InsertText(text);
}

Snowflake ChatWindow::GetOldestListedMessage() {
    return m_chat->GetOldestListedMessage();
}

void ChatWindow::UpdateReactions(Snowflake id) {
    m_chat->UpdateMessageReactions(id);
}

void ChatWindow::SetTopic(const std::string &text) {
    m_topic_text.set_text(text);
    m_topic.set_visible(text.length() > 0);
}

void ChatWindow::AddAttachment(const Glib::RefPtr<Gio::File> &file) {
    m_input->AddAttachment(file);
}

#ifdef WITH_LIBHANDY
void ChatWindow::OpenNewTab(Snowflake id) {
    // open if its the first tab (in which case it really isnt a tab but whatever)
    if (m_tab_switcher->GetNumberOfTabs() == 0) {
        m_signal_action_channel_click.emit(id, false);
    }
    m_tab_switcher->AddChannelTab(id);
}

TabsState ChatWindow::GetTabsState() {
    return m_tab_switcher->GetTabsState();
}

void ChatWindow::UseTabsState(const TabsState &state) {
    m_tab_switcher->UseTabsState(state);
}

void ChatWindow::GoBack() {
    m_tab_switcher->GoBackOnCurrent();
}

void ChatWindow::GoForward() {
    m_tab_switcher->GoForwardOnCurrent();
}

bool ChatWindow::CanGoBack() const {
    return m_tab_switcher->CanGoBackOnCurrent();
}

bool ChatWindow::CanGoForward() const {
    return m_tab_switcher->CanGoForwardOnCurrent();
}

void ChatWindow::GoToPreviousTab() {
    m_tab_switcher->GoToPreviousTab();
}

void ChatWindow::GoToNextTab() {
    m_tab_switcher->GoToNextTab();
}

void ChatWindow::GoToTab(int idx) {
    m_tab_switcher->GoToTab(idx);
}
#endif

Snowflake ChatWindow::GetActiveChannel() const {
    return m_active_channel;
}

bool ChatWindow::OnInputSubmit(ChatSubmitParams data) {
    auto &discord = Abaddon::Get().GetDiscordClient();
    if (!discord.HasSelfChannelPermission(m_active_channel, Permission::SEND_MESSAGES)) return false;
    if (!data.Attachments.empty() && !discord.HasSelfChannelPermission(m_active_channel, Permission::ATTACH_FILES)) return false;

    int nitro_restriction = BaseAttachmentSizeLimit;
    const auto nitro = discord.GetUserData().PremiumType;
    if (!nitro.has_value() || nitro == EPremiumType::None) {
        nitro_restriction = BaseAttachmentSizeLimit;
    } else if (nitro == EPremiumType::NitroClassic) {
        nitro_restriction = NitroClassicAttachmentSizeLimit;
    } else if (nitro == EPremiumType::Nitro) {
        nitro_restriction = NitroAttachmentSizeLimit;
    }

    int guild_restriction = BaseAttachmentSizeLimit;
    if (const auto channel = discord.GetChannel(m_active_channel); channel.has_value() && channel->GuildID.has_value()) {
        if (const auto guild = discord.GetGuild(*channel->GuildID); guild.has_value()) {
            if (!guild->PremiumTier.has_value() || guild->PremiumTier == GuildPremiumTier::NONE || guild->PremiumTier == GuildPremiumTier::TIER_1) {
                guild_restriction = BaseAttachmentSizeLimit;
            } else if (guild->PremiumTier == GuildPremiumTier::TIER_2) {
                guild_restriction = BoostLevel2AttachmentSizeLimit;
            } else if (guild->PremiumTier == GuildPremiumTier::TIER_3) {
                guild_restriction = BoostLevel3AttachmentSizeLimit;
            }
        }
    }

    int restriction = std::max(nitro_restriction, guild_restriction);

    goffset total_size = 0;
    for (const auto &attachment : data.Attachments) {
        const auto info = attachment.File->query_info();
        if (info) {
            const auto size = info->get_size();
            if (size > restriction) {
                m_input->IndicateTooLarge();
                return false;
            }
            total_size += size;
            if (total_size > MaxMessagePayloadSize) {
                m_input->IndicateTooLarge();
                return false;
            }
        }
    }

    if (!m_rate_limit_indicator->CanSpeak())
        return false;

    if (data.Message.empty() && data.Attachments.empty())
        return false;

    data.ChannelID = m_active_channel;
    data.InReplyToID = m_replying_to;
    data.EditingID = m_editing_id;

    if (m_active_channel.IsValid())
        m_signal_action_chat_submit.emit(data); // m_replying_to is checked for invalid in the handler

    if (m_is_replying) StopReplying();
    if (m_is_editing) StopEditing();

    return true;
}

bool ChatWindow::ProcessKeyEvent(GdkEventKey *e) {
    if (e->type != GDK_KEY_PRESS) return false;
    if (e->keyval == GDK_KEY_Up && !(e->state & GDK_SHIFT_MASK) && m_input->IsEmpty()) {
        const auto edit_id = m_chat->GetLastSentEditableMessage();
        if (edit_id.has_value()) {
            StartEditing(*edit_id);
        }

        return true;
    }

    return false;
}

bool ChatWindow::OnKeyPressEvent(GdkEventKey *e) {
    if (m_completer.ProcessKeyPress(e))
        return true;

    if (m_input->ProcessKeyPress(e))
        return true;

    if (ProcessKeyEvent(e))
        return true;

    return false;
}

void ChatWindow::StartReplying(Snowflake message_id) {
    const auto &discord = Abaddon::Get().GetDiscordClient();
    const auto message = *discord.GetMessage(message_id);
    const auto author = discord.GetUser(message.Author.ID);
    m_replying_to = message_id;
    m_is_replying = true;
    m_input->StartReplying();
    if (author.has_value()) {
        m_input_indicator->SetCustomMarkup("Replying to " + author->GetUsernameEscapedBold());
    } else {
        m_input_indicator->SetCustomMarkup("Replying...");
    }
}

void ChatWindow::StopReplying() {
    m_is_replying = false;
    m_replying_to = Snowflake::Invalid;
    m_input->StopReplying();
    m_input_indicator->ClearCustom();
}

void ChatWindow::StartEditing(Snowflake message_id) {
    const auto message = Abaddon::Get().GetDiscordClient().GetMessage(message_id);
    if (!message.has_value()) {
        spdlog::get("ui")->warn("ChatWindow::StartEditing message is nullopt");
        return;
    }
    m_is_editing = true;
    m_editing_id = message_id;
    m_input->StartEditing(*message);
    m_input_indicator->SetCustomMarkup("Editing...");
}

void ChatWindow::StopEditing() {
    m_is_editing = false;
    m_editing_id = Snowflake::Invalid;
    m_input->StopEditing();
    m_input->Clear();
    m_input_indicator->ClearCustom();
}

void ChatWindow::OnScrollEdgeOvershot(Gtk::PositionType pos) {
    if (pos == Gtk::POS_TOP)
        m_signal_action_chat_load_history.emit(m_active_channel);
}

void ChatWindow::OnMessageSendFail(const std::string &nonce, float retry_after) {
    m_chat->SetFailedByNonce(nonce);
}

ChatWindow::type_signal_action_message_edit ChatWindow::signal_action_message_edit() {
    return m_signal_action_message_edit;
}

ChatWindow::type_signal_action_chat_submit ChatWindow::signal_action_chat_submit() {
    return m_signal_action_chat_submit;
}

ChatWindow::type_signal_action_chat_load_history ChatWindow::signal_action_chat_load_history() {
    return m_signal_action_chat_load_history;
}

ChatWindow::type_signal_action_channel_click ChatWindow::signal_action_channel_click() {
    return m_signal_action_channel_click;
}

ChatWindow::type_signal_action_insert_mention ChatWindow::signal_action_insert_mention() {
    return m_signal_action_insert_mention;
}

ChatWindow::type_signal_action_reaction_add ChatWindow::signal_action_reaction_add() {
    return m_signal_action_reaction_add;
}

ChatWindow::type_signal_action_reaction_remove ChatWindow::signal_action_reaction_remove() {
    return m_signal_action_reaction_remove;
}

ChatWindow::type_signal_action_connect ChatWindow::signal_action_connect() {
    return m_signal_action_connect;
}

ChatWindow::type_signal_action_set_token ChatWindow::signal_action_set_token() {
    return m_signal_action_set_token;
}
