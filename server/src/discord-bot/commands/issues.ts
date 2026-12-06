import {
  APIEmbedField,
  BaseMessageOptions,
  ChatInputCommandInteraction,
  EmbedBuilder,
  SlashCommandBuilder
} from 'discord.js';
import { Service } from 'typedi';
import { Permission } from '../../dtos';
import { Command } from '../command-gatherer';
import { GuildIssueCategory, GuildIssues, guildIssueCategories } from '../services/guild-issues';
import { PaginatedMessageCreator } from '../services/paginated-message-creator';

const EMBED_FIELD_VALUE_LIMIT = 1024;
const EMBED_PAGE_CHARACTER_LIMIT = 5500;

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

  constructor(
    private readonly guildIssues: GuildIssues,
    private readonly paginationCreator: PaginatedMessageCreator
  ) {}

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

    const pages = this.createPages(groupedIssues, issueCount);
    await this.paginationCreator.create(interaction, pages);
  }

  private createPages(
    issues: Record<GuildIssueCategory, string[]>,
    issueCount: number
  ): BaseMessageOptions[] {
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

    const pages: BaseMessageOptions[] = [];
    let pageFields: typeof fields = [];
    let pageCharacters = 0;

    for (const field of fields) {
      const fieldCharacters = field.name.length + field.value.length;
      if (
        pageFields.length &&
        (pageFields.length === 25 || pageCharacters + fieldCharacters > EMBED_PAGE_CHARACTER_LIMIT)
      ) {
        pages.push(this.createPage(issueCount, pageFields));
        pageFields = [];
        pageCharacters = 0;
      }
      pageFields.push(field);
      pageCharacters += fieldCharacters;
    }

    if (pageFields.length) pages.push(this.createPage(issueCount, pageFields));
    return pages;
  }

  private createPage(issueCount: number, fields: APIEmbedField[]): BaseMessageOptions {
    return {
      embeds: [
        new EmbedBuilder()
          .setTitle(`Guild issues (${issueCount})`)
          .setColor(0xe8a838)
          .addFields(fields)
      ]
    };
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
