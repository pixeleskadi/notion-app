const { v4: uuidv4 } = require("uuid");

function runSchema(db) {
  // Users table
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      created_at TEXT DEFAULT (datetime('now'))
    );
  `);

  // Pages table
  db.exec(`
    CREATE TABLE IF NOT EXISTS pages (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL DEFAULT 'Untitled',
      type TEXT NOT NULL DEFAULT 'page',
      icon TEXT,
      cover_url TEXT,
      full_width INTEGER NOT NULL DEFAULT 0,
      parent_id TEXT,
      owner_id TEXT NOT NULL,
      sharing TEXT NOT NULL DEFAULT 'private',
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (owner_id) REFERENCES users(id),
      FOREIGN KEY (parent_id) REFERENCES pages(id)
    );
  `);

  // Blocks table
  db.exec(`
    CREATE TABLE IF NOT EXISTS blocks (
      id TEXT PRIMARY KEY,
      page_id TEXT NOT NULL,
      type TEXT NOT NULL,
      content TEXT,
      color TEXT,
      position INTEGER NOT NULL DEFAULT 0,
      parent_block_id TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (page_id) REFERENCES pages(id) ON DELETE CASCADE
    );
  `);

  // Page Versions table — snapshot-based version history
  db.exec(`
    CREATE TABLE IF NOT EXISTS page_versions (
      id TEXT PRIMARY KEY,
      page_id TEXT NOT NULL,
      title TEXT NOT NULL,
      icon TEXT,
      snapshot TEXT NOT NULL,
      created_by TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (page_id) REFERENCES pages(id) ON DELETE CASCADE,
      FOREIGN KEY (created_by) REFERENCES users(id)
    );
  `);
  db.exec(
    `CREATE INDEX IF NOT EXISTS idx_page_versions_page_id ON page_versions(page_id, created_at DESC);`,
  );

  // DB Properties table
  db.exec(`
    CREATE TABLE IF NOT EXISTS db_properties (
      id TEXT PRIMARY KEY,
      database_id TEXT NOT NULL,
      name TEXT NOT NULL,
      type TEXT NOT NULL,
      config TEXT,
      position INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (database_id) REFERENCES pages(id) ON DELETE CASCADE
    );
  `);

  // DB Rows table
  db.exec(`
    CREATE TABLE IF NOT EXISTS db_rows (
      id TEXT PRIMARY KEY,
      database_id TEXT NOT NULL,
      page_id TEXT NOT NULL,
      cells TEXT NOT NULL DEFAULT '{}',
      position INTEGER NOT NULL DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (database_id) REFERENCES pages(id) ON DELETE CASCADE,
      FOREIGN KEY (page_id) REFERENCES pages(id) ON DELETE CASCADE
    );
  `);

  // DB Cells table
  db.exec(`
    CREATE TABLE IF NOT EXISTS db_cells (
      id TEXT PRIMARY KEY,
      row_id TEXT NOT NULL,
      property_id TEXT NOT NULL,
      value TEXT,
      FOREIGN KEY (row_id) REFERENCES db_rows(id) ON DELETE CASCADE,
      FOREIGN KEY (property_id) REFERENCES db_properties(id) ON DELETE CASCADE
    );
  `);

  // Database View State — persists each user's sort/filter/active-view preference per database
  db.exec(`
    CREATE TABLE IF NOT EXISTS database_view_state (
      id TEXT PRIMARY KEY,
      database_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      active_view TEXT DEFAULT 'table',
      sorts TEXT DEFAULT '[]',
      filters TEXT DEFAULT '[]',
      updated_at TEXT DEFAULT (datetime('now')),
      UNIQUE(database_id, user_id),
      FOREIGN KEY (database_id) REFERENCES pages(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
  `);

  // Per-user page interaction state — pinned flag and last-visited timestamp.
  // Kept separate from `pages` since pinning/recents are personal, not shared workspace state.
  db.exec(`
    CREATE TABLE IF NOT EXISTS user_page_state (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      page_id TEXT NOT NULL,
      pinned INTEGER NOT NULL DEFAULT 0,
      pinned_position INTEGER NOT NULL DEFAULT 0,
      last_visited_at TEXT,
      UNIQUE(user_id, page_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (page_id) REFERENCES pages(id) ON DELETE CASCADE
    );
  `);
  db.exec(
    `CREATE INDEX IF NOT EXISTS idx_user_page_state_user ON user_page_state(user_id);`,
  );

  // Sidebar Folders — organizational layer independent of page parent_id hierarchy.
  // A folder can nest inside another folder (parent_folder_id), and is owned per-user
  // so each collaborator can organize their own sidebar view without affecting the other.
  db.exec(`
    CREATE TABLE IF NOT EXISTS sidebar_folders (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      icon TEXT DEFAULT '📁',
      kind TEXT NOT NULL DEFAULT 'custom',
      parent_folder_id TEXT,
      owner_id TEXT NOT NULL,
      position INTEGER NOT NULL DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (parent_folder_id) REFERENCES sidebar_folders(id) ON DELETE CASCADE,
      FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE
    );
  `);
  db.exec(
    `CREATE INDEX IF NOT EXISTS idx_sidebar_folders_owner ON sidebar_folders(owner_id);`,
  );
  db.exec(
    `CREATE INDEX IF NOT EXISTS idx_sidebar_folders_parent ON sidebar_folders(parent_folder_id);`,
  );

  // Folder Items — links a page (any type: page, database, or inline-database page) to a folder.
  // A page can belong to multiple folders since this is a tagging layer, not a move operation.
  db.exec(`
    CREATE TABLE IF NOT EXISTS folder_items (
      id TEXT PRIMARY KEY,
      folder_id TEXT NOT NULL,
      page_id TEXT NOT NULL,
      position INTEGER NOT NULL DEFAULT 0,
      pinned INTEGER NOT NULL DEFAULT 0,
      added_by TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      UNIQUE(folder_id, page_id),
      FOREIGN KEY (folder_id) REFERENCES sidebar_folders(id) ON DELETE CASCADE,
      FOREIGN KEY (page_id) REFERENCES pages(id) ON DELETE CASCADE,
      FOREIGN KEY (added_by) REFERENCES users(id)
    );
  `);
  db.exec(
    `CREATE INDEX IF NOT EXISTS idx_folder_items_folder ON folder_items(folder_id);`,
  );
  db.exec(
    `CREATE INDEX IF NOT EXISTS idx_folder_items_page ON folder_items(page_id);`,
  );

  // Page Permissions table
  db.exec(`
    CREATE TABLE IF NOT EXISTS page_permissions (
      id TEXT PRIMARY KEY,
      page_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      level TEXT NOT NULL DEFAULT 'view',
      FOREIGN KEY (page_id) REFERENCES pages(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
  `);

  // Comments table
  db.exec(`
    CREATE TABLE IF NOT EXISTS comments (
      id TEXT PRIMARY KEY,
      page_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      content TEXT NOT NULL,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (page_id) REFERENCES pages(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
  `);

  // Indexes
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_blocks_page_id ON blocks(page_id);
    CREATE INDEX IF NOT EXISTS idx_db_rows_database_id ON db_rows(database_id);
    CREATE INDEX IF NOT EXISTS idx_db_cells_row_id ON db_cells(row_id);
    CREATE INDEX IF NOT EXISTS idx_pages_parent_id ON pages(parent_id);
    CREATE INDEX IF NOT EXISTS idx_pages_owner_id ON pages(owner_id);
  `);
  const columns = new Set(
    db
      .prepare("PRAGMA table_info(pages)")
      .all()
      .map((c) => c.name),
  );
  for (const [name, definition] of Object.entries({
    trashed_at: "TEXT",
    archived_at: "TEXT",
    locked: "INTEGER NOT NULL DEFAULT 0",
    revision: "INTEGER NOT NULL DEFAULT 0",
    inherit_permissions: "INTEGER NOT NULL DEFAULT 1",
    font: "TEXT NOT NULL DEFAULT 'default'",
    small_text: "INTEGER NOT NULL DEFAULT 0",
    cover_position: "INTEGER NOT NULL DEFAULT 50",
  }))
    if (!columns.has(name))
      db.exec(`ALTER TABLE pages ADD COLUMN ${name} ${definition}`);
  db.exec(`
    CREATE TABLE IF NOT EXISTS page_references (
      source_page_id TEXT NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
      source_block_id TEXT NOT NULL, target_page_id TEXT NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
      kind TEXT NOT NULL DEFAULT 'mention', PRIMARY KEY(source_block_id, target_page_id, kind)
    );
    CREATE INDEX IF NOT EXISTS idx_references_target ON page_references(target_page_id);
    CREATE TABLE IF NOT EXISTS assets (
      filename TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES users(id), page_id TEXT REFERENCES pages(id),
      name TEXT, mime TEXT, size INTEGER, created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), page_id TEXT REFERENCES pages(id) ON DELETE CASCADE,
      content TEXT NOT NULL, read_at TEXT, created_at TEXT DEFAULT (datetime('now'))
    );
  `);
  const commentColumns = new Set(
    db
      .prepare("PRAGMA table_info(comments)")
      .all()
      .map((c) => c.name),
  );
  for (const [name, definition] of Object.entries({
    parent_id: "TEXT",
    block_id: "TEXT",
    selected_text: "TEXT",
    resolved_at: "TEXT",
    updated_at: "TEXT",
    reactions: "TEXT NOT NULL DEFAULT '{}'",
  })) {
    if (!commentColumns.has(name))
      db.exec(`ALTER TABLE comments ADD COLUMN ${name} ${definition}`);
  }
  const userColumns = new Set(db.prepare("PRAGMA table_info(users)").all().map((column) => column.name));
  if (!userColumns.has("auth_version"))
    db.exec("ALTER TABLE users ADD COLUMN auth_version INTEGER NOT NULL DEFAULT 0");
  if (!userColumns.has("email"))
    db.exec("ALTER TABLE users ADD COLUMN email TEXT COLLATE NOCASE");
  if (!userColumns.has("google_subject"))
    db.exec("ALTER TABLE users ADD COLUMN google_subject TEXT");
  if (!userColumns.has("workspace_member"))
    db.exec("ALTER TABLE users ADD COLUMN workspace_member INTEGER NOT NULL DEFAULT 1");
  db.exec("CREATE UNIQUE INDEX IF NOT EXISTS users_email_unique ON users(email)");
  db.exec("CREATE UNIQUE INDEX IF NOT EXISTS users_google_unique ON users(google_subject)");
  db.exec(`
    CREATE TABLE IF NOT EXISTS auth_sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      auth_version INTEGER NOT NULL,
      expires_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS auth_sessions_expiry ON auth_sessions(expires_at);
  `);
  require("./databaseSchema").runDatabaseSchema(db);
  require("./searchSchema").installSearch(db);
  require("./queryIndex").installQueryIndex(db);
  require("./historySchema").installHistory(db);
  require("../services/jobs").installJobs(db);
  require("../services/rowPolicies").installRowPolicies(db);
}

module.exports = { runSchema };
