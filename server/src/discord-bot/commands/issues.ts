import { ChatInputCommandInteraction, EmbedBuilder, SlashCommandBuilder } from 'discord.js';
import { Service } from 'typedi';
import { Permission } from '../../dtos';
import { Command } from '../command-gatherer';
import { GuildIssue, GuildIssues } from '../services/guild-issues';

const categoryDetails: Record<GuildIssue['category'], { heading: string; emoji: string }> = {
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
    const issues = await this.guildIssues.getIssues();
    if (!issues.length) {
      await interaction.editReply({ content: 'No guild roster issues found.' });
      return;
    }

    const grouped = new Map<GuildIssue['category'], GuildIssue[]>();
    for (const issue of issues) {
      const group = grouped.get(issue.category) ?? [];
      group.push(issue);
      grouped.set(issue.category, group);
    }

    const embeds: EmbedBuilder[] = [];
    let embed = this.createEmbed(issues.length);
    let fieldCount = 0;

    for (const [category, categoryIssues] of Array.from(grouped.entries())) {
      const { heading, emoji } = categoryDetails[category];
      const remaining = categoryIssues.map(issue => `**${issue.title}**\n${issue.details}`);
      let part = 1;

      while (remaining.length > 0) {
        let value = '';
        while (remaining.length > 0) {
          const next = remaining[0] ?? '';
          const candidate = value ? `${value}\n\n${next}` : next;
          if (candidate.length > 1024) {
            if (value) break;
            value = `${next.slice(0, 1000)}…`;
            remaining.shift();
            break;
          }
          value = candidate;
          remaining.shift();
        }

        if (fieldCount === 25) {
          embeds.push(embed);
          embed = this.createEmbed(issues.length);
          fieldCount = 0;
        }
        embed.addFields({
          name: `${emoji} ${heading}${part > 1 ? ` (continued ${part})` : ''}`,
          value
        });
        fieldCount += 1;
        part += 1;
      }
    }

    embeds.push(embed);
    await interaction.editReply({ embeds });
  }

  private createEmbed(issueCount: number) {
    return new EmbedBuilder()
      .setTitle(`Guild issues (${issueCount})`)
      .setDescription(
        'Review each category and follow the suggested action to resolve the roster issue.'
      )
      .setColor(0xe8a838);
  }
}
