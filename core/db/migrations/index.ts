import { DatabaseWrapper } from '../database'

export interface Migration {
  id: string
  up: (db: DatabaseWrapper) => void
}

export const migrations: Migration[] = [
  {
    id: '001_initial',
    up: (db) => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS accounts (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          plan_tier TEXT NOT NULL DEFAULT 'standard',
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS users (
          id TEXT PRIMARY KEY,
          account_id TEXT NOT NULL,
          email TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL DEFAULT '',
          role TEXT NOT NULL DEFAULT 'agent',
          password_hash TEXT NOT NULL,
          last_login TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS customers (
          id TEXT PRIMARY KEY,
          account_id TEXT NOT NULL,
          phone TEXT NOT NULL,
          first_name TEXT NOT NULL DEFAULT '',
          last_name TEXT NOT NULL DEFAULT '',
          email TEXT DEFAULT '',
          lead_status TEXT NOT NULL DEFAULT 'lead',
          lead_score INTEGER NOT NULL DEFAULT 0,
          pipeline_stage TEXT NOT NULL DEFAULT 'new',
          deal_value REAL NOT NULL DEFAULT 0,
          tags TEXT NOT NULL DEFAULT '[]',
          custom_fields TEXT NOT NULL DEFAULT '{}',
          deleted_at TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS customer_messages (
          id TEXT PRIMARY KEY,
          account_id TEXT NOT NULL,
          customer_id TEXT,
          phone TEXT NOT NULL,
          direction TEXT NOT NULL,
          body TEXT NOT NULL,
          gateway_id TEXT,
          status TEXT NOT NULL DEFAULT 'received',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS segments (
          id TEXT PRIMARY KEY,
          account_id TEXT NOT NULL,
          name TEXT NOT NULL,
          rules TEXT NOT NULL DEFAULT '{"operator":"AND","conditions":[]}',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS subscription_plans (
          id TEXT PRIMARY KEY,
          account_id TEXT NOT NULL,
          name TEXT NOT NULL,
          price REAL NOT NULL DEFAULT 0,
          billing_cycle TEXT NOT NULL DEFAULT 'monthly',
          features TEXT NOT NULL DEFAULT '[]',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS subscriptions (
          id TEXT PRIMARY KEY,
          account_id TEXT NOT NULL,
          customer_id TEXT NOT NULL,
          plan_id TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'active',
          next_billing_date TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE,
          FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE,
          FOREIGN KEY (plan_id) REFERENCES subscription_plans(id)
        );

        CREATE TABLE IF NOT EXISTS billing_records (
          id TEXT PRIMARY KEY,
          account_id TEXT NOT NULL,
          subscription_id TEXT NOT NULL,
          customer_id TEXT NOT NULL,
          amount REAL NOT NULL,
          status TEXT NOT NULL DEFAULT 'unpaid',
          due_date TEXT NOT NULL,
          paid_at TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE,
          FOREIGN KEY (subscription_id) REFERENCES subscriptions(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS templates (
          id TEXT PRIMARY KEY,
          account_id TEXT NOT NULL,
          name TEXT NOT NULL,
          body TEXT NOT NULL,
          category TEXT NOT NULL DEFAULT 'marketing',
          version INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS campaigns (
          id TEXT PRIMARY KEY,
          account_id TEXT NOT NULL,
          name TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'draft',
          scheduled_at TEXT,
          template_id TEXT,
          segment_id TEXT,
          sms_method TEXT NOT NULL DEFAULT 'hybrid',
          total_count INTEGER NOT NULL DEFAULT 0,
          sent_count INTEGER NOT NULL DEFAULT 0,
          delivered_count INTEGER NOT NULL DEFAULT 0,
          failed_count INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS sms_messages (
          id TEXT PRIMARY KEY,
          account_id TEXT NOT NULL,
          campaign_id TEXT,
          customer_id TEXT,
          phone_to TEXT NOT NULL,
          content TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'queued',
          method TEXT,
          provider_or_sim TEXT,
          external_id TEXT,
          idempotency_key TEXT UNIQUE,
          retry_count INTEGER NOT NULL DEFAULT 0,
          max_retries INTEGER NOT NULL DEFAULT 3,
          error_message TEXT,
          next_retry_at TEXT,
          sent_at TEXT,
          delivered_at TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS sms_gateways (
          id TEXT PRIMARY KEY,
          account_id TEXT NOT NULL,
          type TEXT NOT NULL,
          name TEXT NOT NULL,
          com_port_or_host TEXT NOT NULL DEFAULT '',
          config_json TEXT NOT NULL DEFAULT '{}',
          is_active INTEGER NOT NULL DEFAULT 1,
          health_status TEXT NOT NULL DEFAULT 'healthy',
          priority INTEGER NOT NULL DEFAULT 10,
          rate_limit_per_min INTEGER NOT NULL DEFAULT 20,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS opt_out_list (
          id TEXT PRIMARY KEY,
          account_id TEXT NOT NULL,
          phone TEXT NOT NULL,
          reason TEXT NOT NULL DEFAULT 'STOP',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(account_id, phone)
        );

        CREATE TABLE IF NOT EXISTS automation_rules (
          id TEXT PRIMARY KEY,
          account_id TEXT NOT NULL,
          name TEXT NOT NULL,
          trigger_type TEXT NOT NULL,
          trigger_config TEXT NOT NULL DEFAULT '{}',
          conditions_json TEXT NOT NULL DEFAULT '[]',
          actions_json TEXT NOT NULL DEFAULT '[]',
          is_active INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS automation_runs (
          id TEXT PRIMARY KEY,
          rule_id TEXT NOT NULL,
          customer_id TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'pending',
          current_step INTEGER NOT NULL DEFAULT 0,
          resume_at TEXT,
          context_json TEXT NOT NULL DEFAULT '{}',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          FOREIGN KEY (rule_id) REFERENCES automation_rules(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS audit_log (
          id TEXT PRIMARY KEY,
          account_id TEXT NOT NULL,
          actor_id TEXT,
          action TEXT NOT NULL,
          entity_type TEXT NOT NULL,
          entity_id TEXT,
          details TEXT NOT NULL DEFAULT '{}',
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS app_config (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL
        );
      `)
    },
  },
  {
    id: '002_indexes',
    up: (db) => {
      db.exec(`
        CREATE INDEX IF NOT EXISTS idx_customers_phone ON customers(account_id, phone);
        CREATE INDEX IF NOT EXISTS idx_sms_messages_campaign ON sms_messages(campaign_id);
        CREATE INDEX IF NOT EXISTS idx_sms_messages_status ON sms_messages(status);
        CREATE INDEX IF NOT EXISTS idx_subscriptions_billing ON subscriptions(next_billing_date, status);
        CREATE INDEX IF NOT EXISTS idx_customer_messages_phone ON customer_messages(account_id, phone);
        CREATE INDEX IF NOT EXISTS idx_opt_out_phone ON opt_out_list(account_id, phone);
      `)
    },
  },
  {
    id: '003_enterprise',
    up: (db) => {
      db.exec(`
        ALTER TABLE campaigns ADD COLUMN variant_b_template_id TEXT;
        ALTER TABLE sms_messages ADD COLUMN variant TEXT;

        CREATE TABLE IF NOT EXISTS autoresponder_rules (
          id TEXT PRIMARY KEY,
          account_id TEXT NOT NULL,
          name TEXT NOT NULL,
          keyword TEXT NOT NULL,
          match_type TEXT NOT NULL DEFAULT 'contains',
          template_id TEXT NOT NULL,
          is_active INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
        );
      `)
    },
  },
  {
    id: '004_global_routing',
    up: (db) => {
      db.exec(`
        ALTER TABLE sms_messages ADD COLUMN country_code TEXT;

        CREATE TABLE IF NOT EXISTS routing_rules (
          id TEXT PRIMARY KEY,
          account_id TEXT NOT NULL,
          country_calling_code TEXT NOT NULL,
          gateway_id TEXT NOT NULL,
          priority INTEGER NOT NULL DEFAULT 1,
          cost_per_sms REAL NOT NULL DEFAULT 0,
          is_active INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE,
          FOREIGN KEY (gateway_id) REFERENCES sms_gateways(id) ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS idx_routing_rules_lookup ON routing_rules(account_id, country_calling_code, is_active, priority);
      `)
    },
  },
  {
    id: '005_gateway_usage',
    up: (db) => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS gateway_usage (
          gateway_id TEXT NOT NULL,
          period_type TEXT NOT NULL,
          period_key TEXT NOT NULL,
          sent_count INTEGER NOT NULL DEFAULT 0,
          PRIMARY KEY (gateway_id, period_type, period_key),
          FOREIGN KEY (gateway_id) REFERENCES sms_gateways(id) ON DELETE CASCADE
        );
      `)
    },
  },
  {
    id: '006_user_scripts',
    up: (db) => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS user_scripts (
          id TEXT PRIMARY KEY,
          account_id TEXT NOT NULL,
          name TEXT NOT NULL,
          code TEXT NOT NULL DEFAULT '',
          hook TEXT NOT NULL DEFAULT 'onBeforeSend',
          is_active INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
        );
      `)
    },
  },
]

export function runMigrations(db: DatabaseWrapper): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS migrations (
      id TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `)

  const applied = new Set(
    db.all<{ id: string }>('SELECT id FROM migrations').map((m) => m.id)
  )

  for (const migration of migrations) {
    if (!applied.has(migration.id)) {
      db.transaction(() => {
        migration.up(db)
        db.run('INSERT INTO migrations (id) VALUES (?)', [migration.id])
      })
    }
  }
}
