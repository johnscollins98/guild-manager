import { ChatInputCommandInteraction, EmbedBuilder, SlashCommandBuilder } from 'discord.js';
import { Service } from 'typedi';
import { Permission } from '../../dtos';
import { Command } from '../command-gatherer';
import { GuildIssueCategory, GuildIssues, guildIssueCategories } from '../services/guild-issues';

const EMBED_FIELD_VALUE_LIMIT = 1024;

const categoryDetails: Record<GuildIssueCategory, { heading: string; emoji: string }> = {
  role: { heading: 'Role mismatches', emoji: '🎭' },
  duplicate: { heading: 'Duplicate matches', emoji: '👥' },
  'missing-gw2': { heading: 'Missing from GW2', emoji: '🎮' },
  'missing-discord': { heading: 'Missing from Discord', emoji: '💬' },
  invited: { heading: 'Invited members', emoji: '✉️' },
  pending: { heading: 'Pending members', emoji: '⏳' }
};

@Service()
export default class IssuesCommand implements Command {
  readonly name = 'issues';

  constructor(private readonly guildIssues: GuildIssues) {}

  async getConfig() {
    return new SlashCommandBuilder().setName(this.name).setDescription('List guild roster issues');
  }

  getRequiredPermissions(): Permission[] {
    return ['MEMBERS'];
  }

  async execute(interaction: ChatInputCommandInteraction) {
    const groupedIssues = await this.guildIssues.getIssues();
    const issueCount = guildIssueCategories.reduce(
      (count, category) => count + groupedIssues[category].length,
      0
    );
    if (!issueCount) {
      await interaction.editReply({ content: 'No guild roster issues found.' });
      return;
    }

    const embeds = this.createEmbeds(groupedIssues, issueCount);
    await interaction.editReply({ embeds });
  }

  private createEmbeds(issues: Record<GuildIssueCategory, string[]>, issueCount: number) {
    const fields = guildIssueCategories.flatMap(category => {
      const lines = issues[category];
      if (!lines.length) return [];

      const { heading, emoji } = categoryDetails[category];

      const categoryChunks = splitCategoryIfTooLong(lines);
      return categoryChunks.map((value, index) => ({
        name: `${emoji} ${heading}${index ? ' (continued)' : ''}`,
        value
      }));
    });

    const embeds: EmbedBuilder[] = [];
    for (let index = 0; index < fields.length; index += 25) {
      embeds.push(
        new EmbedBuilder()
          .setTitle(`Guild issues (${issueCount})`)
          .setColor(0xe8a838)
          .addFields(fields.slice(index, index + 25))
      );
    }
    return embeds;
  }
}

// Start a new field before the limit rather than cutting an issue line or losing an entry.
const splitCategoryIfTooLong = (lines: string[]): string[] => {
  const chunks: string[] = [];
  let chunk = '';
  for (const line of lines) {
    if (chunk && `${chunk}\n${line}`.length > EMBED_FIELD_VALUE_LIMIT) {
      chunks.push(chunk);
      chunk = '';
    }
    chunk = chunk ? `${chunk}\n${line}` : line.slice(0, EMBED_FIELD_VALUE_LIMIT);
  }
  if (chunk) chunks.push(chunk);
  return chunks;
};
