import { GuildMember, GuildTextBasedChannel } from 'discord.js';
import { Service } from 'typedi';

@Service()
export class WelcomeMessageCleaner {
  async clean(
    member: GuildMember,
    channel: GuildTextBasedChannel | undefined
  ): Promise<number | undefined> {
    if (!channel || !('messages' in channel)) return 0;

    try {
      const messages = await channel.messages.fetch({ limit: 100 });
      const matchingMessages = [];
      for (const message of messages.toJSON()) {
        if (!message.author.bot) continue;

        let repliesToMember = false;
        const referencedMessageId = message.reference?.messageId;
        if (referencedMessageId) {
          try {
            const referencedMessage = await channel.messages.fetch(referencedMessageId);
            repliesToMember = referencedMessage.author.id === member.id;
          } catch {
            // The referenced message may have been deleted or become inaccessible.
          }
        }

        if (message.mentions.users.has(member.id) || repliesToMember) {
          matchingMessages.push(message);
        }
      }

      for (const message of matchingMessages) await message.delete();
      return matchingMessages.length;
    } catch (error) {
      console.error('Could not clean bot messages from the welcome channel.', error);
      return undefined;
    }
  }
}
