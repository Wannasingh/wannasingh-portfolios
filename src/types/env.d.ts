declare global {
  namespace NodeJS {
    interface ProcessEnv {
      // PF-29: Infisical folder /Mail, given to the Next.js container only.
      CLOUDFLARE_ACCOUNT_ID?: string;
      CLOUDFLARE_EMAIL_TOKEN?: string;
      CONTACT_MAIL_FROM?: string;
      CONTACT_MAIL_TO?: string;
    }
  }
}

export {};
