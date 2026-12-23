import MailIcon from '@mui/icons-material/Mail';
import { Box, List, ListItem, Stack, Typography } from '@mui/material';
import { Gw2Icon } from '../../common/gw2-icon';
import CollapsibleSection from './collapsible-section';
import type { SuggestedFix } from './types';

interface Props {
  fixes: Extract<SuggestedFix, { kind: 'fyi' }>[];
}

const FyiSection = ({ fixes }: Props) => (
  <CollapsibleSection label="FYI issues section" title="FYI — no action required yet">
    <List disablePadding>
      {fixes.map(({ member, message, key }) => {
        return (
          <ListItem key={key} divider>
            <Box
              sx={{
                width: theme => theme.spacing(5.25),
                mr: 1,
                display: 'flex',
                justifyContent: 'center',
                flexShrink: 0
              }}
            >
              {member.issues.missingGW2 ? (
                <Gw2Icon
                  width="24"
                  height="24"
                  color="var(--mui-palette-info-main)"
                  aria-label="GW2 account missing"
                />
              ) : (
                <MailIcon color="info" aria-label="Invited member" />
              )}
            </Box>
            <Stack spacing={0.5}>
              <Typography variant="body2" fontWeight={600}>
                {member.accountName}
              </Typography>
              <Typography variant="caption" color="text.secondary">
                {message}
              </Typography>
            </Stack>
          </ListItem>
        );
      })}
    </List>
  </CollapsibleSection>
);

export default FyiSection;
