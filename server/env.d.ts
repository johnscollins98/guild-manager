declare namespace NodeJS {
  interface ProcessEnv {
    BOT_TOKEN: string;
    DISCORD_GUILD_ID: string;
    GW2_GUILD_ID: string;
    GW2_API_TOKEN: string;
    PORT: string;
    DATABASE_URL: string;
    DISCORD_CLIENT_ID: string;
    DISCORD_CLIENT_SECRET: string;
    DISCORD_AUTH_REDIRECT: string;
    AUTH_ACCESS: string;
    AUTH_MANAGE_EVENTS: string;
    AUTH_MANAGE_WARNINGS: string;
    AUTH_MANAGE_MEMBERS: string;
    AUTH_MANAGE_RECRUITMENT: string;
    EVENT_ROLES: string;
    INVITED_ROLE_ID: string;
    PENDING_ROLE_ID: string;
    WELCOME_CHANNEL_ID: string;
    SESSION_SECRET: string;
    FRONT_END_BASE_URL: string;
    NODE_ENV: string;
    SKIP_AUTH: string;
    EVENT_UPDATE_INTERVAL_HOURS?: string;
  }
}
