import {
  hashPin,
  isValidPin,
  randomId,
  randomSaltHex,
  randomToken,
  sha256Hex,
  timingSafeEqualHex,
  verifySecretCode,
} from './crypto.js';
import type { D1Database } from '../shared/db.js';
import { AppError, logProblem } from '../shared/http.js';
import { MESSAGES } from './messages.js';
import type {
  AccountsEnv,
  LoginResult,
  PublicAccount,
  Role,
  SetupPersonInput,
  WhoAmI,
} from './types.js';

const MAX_ACCOUNTS = 5;
const TRIES_BEFORE_WAIT = 10; // wrong PINs from new phones, all counted together
const FIRST_WAIT_MS = 5 * 60 * 1000; // after the first 10
const LATER_WAIT_MS = 60 * 60 * 1000; // after every 10 more
const TRY_WINDOW_MS = 24 * 60 * 60 * 1000; // wrong tries are forgotten after a quiet day
const SESSION_TTL_MS = 365 * 24 * 60 * 60 * 1000; // ends only after a full year of not being used
const SESSION_RENEW_MS = 24 * 60 * 60 * 1000; // push the end date out at most once a day
const SEEN_THROTTLE_MS = 10 * 60 * 1000; // save "last here" at most every 10 minutes
const REPEAT_WINDOW_MS = 30 * 1000; // the same request again this soon is a double tap
const VISIT_GAP_MS = 30 * 60 * 1000; // away this long means a new visit
const MAX_FIELD_LEN = 64;
const MAX_DEVICE_LEN = 128;

function safeTrim(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/**
 * A name, picture, or color people can actually see. Returns '' for anything else:
 * invisible characters only, hidden control or text-flipping characters, broken text.
 */
function cleanText(value: unknown): string {
  const text = safeTrim(value).normalize('NFC');
  const hidden = /[\p{Cc}\p{Cs}\p{Zl}\p{Zp}\u202A-\u202E\u2066-\u2069]/u;
  const visible = text.replace(/[\p{Default_Ignorable_Code_Point}\p{White_Space}\u2800]/gu, '');
  return visible && !hidden.test(text) ? text : '';
}

/** Blank means "pick one for me". Anything else must be safe to use in a web address. */
function cleanNewId(value: unknown): string | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(value)) {
    throw new AppError(400, 'INVALID_ID', MESSAGES.badNewId);
  }
  return value;
}

/** Missing field: null (leave it alone). Present but unusable: 400, never silently ignored. */
function optionalField(value: unknown, message: string): string | null {
  if (value === undefined) return null;
  const clean = cleanText(value);
  if (!clean || clean.length > MAX_FIELD_LEN) {
    throw new AppError(400, 'INVALID_PROFILE', message);
  }
  return clean;
}

interface AccountRow {
  id: string;
  role: Role;
  display_name: string;
  avatar: string;
  color: string;
  pin_salt: string;
  pin_hash: string;
  is_active: number;
  pin_reset_notice: number;
  auth_version: number;
  last_seen_at: number | null;
  previous_seen_at: number | null;
}

/** When their visit before this one was. Coming back within the gap is the same visit. */
function lastHere(
  row: Pick<AccountRow, 'last_seen_at' | 'previous_seen_at'>,
  now: number
): number | null {
  return (row.last_seen_at ?? 0) <= now - VISIT_GAP_MS ? row.last_seen_at : row.previous_seen_at;
}

function toPublicAccount(
  row: Omit<AccountRow, 'pin_salt' | 'pin_hash' | 'pin_reset_notice' | 'auth_version' | 'last_seen_at' | 'previous_seen_at'>
): PublicAccount {
  return {
    id: row.id,
    role: row.role,
    displayName: row.display_name,
    avatar: row.avatar,
    color: row.color,
    isActive: row.is_active === 1,
  };
}

export class AccountsService {
  private readonly db: D1Database;
  private readonly pinSecret: string;
  private readonly setupCode: string;
  private readonly recoveryCode: string;

  constructor(env: AccountsEnv) {
    this.db = env.DB;
    this.pinSecret = env.PIN_SECRET;
    // Saved secrets often pick up a stray space or line break.
    this.setupCode = safeTrim(env.SETUP_CODE);
    this.recoveryCode = safeTrim(env.RECOVERY_CODE);
  }

  async listProfiles(): Promise<PublicAccount[]> {
    const res = await this.db
      .prepare(
        "SELECT id, role, display_name, avatar, color, is_active FROM accounts ORDER BY CASE WHEN role = 'admin' THEN 0 ELSE 1 END, created_at ASC"
      )
      .all<{
        id: string;
        role: Role;
        display_name: string;
        avatar: string;
        color: string;
        is_active: number;
      }>();
    return res.results.map(toPublicAccount);
  }

  async setup(setupCode: unknown, people: SetupPersonInput[], now = Date.now()): Promise<PublicAccount[]> {
    const cleanCode = safeTrim(setupCode);
    const ok = await verifySecretCode(cleanCode, this.setupCode);
    if (!ok) {
      throw new AppError(403, 'BAD_SETUP_CODE', MESSAGES.badSetupCode);
    }

    if (!Array.isArray(people)) {
      throw new AppError(400, 'INVALID_PROFILE', 'Each person needs a name, picture, and color.');
    }

    // Check the input first, so a typo is never reported as "already done".
    if (people.some((p) => p?.role !== 'admin' && p?.role !== 'kid')) {
      throw new AppError(400, 'INVALID_ROLES', 'Each person must be an admin or a kid.');
    }
    if (people.length > MAX_ACCOUNTS) {
      throw new AppError(409, 'SITE_FULL', MESSAGES.siteFull);
    }
    const admins = people.filter((p) => p?.role === 'admin');
    if (admins.length !== 1) {
      throw new AppError(400, 'INVALID_ROLES', 'Setup needs 1 grown-up.');
    }

    for (const p of people) {
      if (!isValidPin(p?.pin)) {
        throw new AppError(400, 'INVALID_PIN', MESSAGES.invalidPinFormat);
      }
      const displayName = cleanText(p.displayName);
      const avatar = cleanText(p.avatar);
      const color = cleanText(p.color);
      if (
        !displayName ||
        !avatar ||
        !color ||
        displayName.length > MAX_FIELD_LEN ||
        avatar.length > MAX_FIELD_LEN ||
        color.length > MAX_FIELD_LEN
      ) {
        throw new AppError(400, 'INVALID_PROFILE', 'Each person needs a name, picture, and color.');
      }
    }

    const givenIds = people.map((p) => cleanNewId(p.id)).filter((id) => id !== null);
    if (new Set(givenIds).size !== givenIds.length) {
      throw new AppError(409, 'DUPLICATE_ID', MESSAGES.duplicateId);
    }

    if (await this.isSetupDone()) {
      throw new AppError(409, 'SETUP_DONE', MESSAGES.setupAlreadyDone);
    }

    const codeHash = await sha256Hex(cleanCode);
    const statements = [
      this.db.prepare('INSERT INTO setup_state (id, completed_at) VALUES (1, ?)').bind(now),
      this.db
        .prepare("INSERT INTO used_codes (code_hash, purpose, used_at) VALUES (?, 'setup', ?)")
        .bind(codeHash, now),
    ];

    const created: PublicAccount[] = [];
    for (const p of people) {
      const id = cleanNewId(p.id) ?? randomId(p.role === 'admin' ? 'admin' : 'kid');
      const displayName = cleanText(p.displayName);
      const avatar = cleanText(p.avatar);
      const color = cleanText(p.color);
      const salt = randomSaltHex();
      const pinHash = await hashPin(p.pin, salt, this.pinSecret);

      statements.push(
        this.db
          .prepare(
            `INSERT INTO accounts (
              id, role, display_name, avatar, color, pin_salt, pin_hash,
              is_active, pin_reset_notice, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, 0, ?, ?)`
          )
          .bind(id, p.role, displayName, avatar, color, salt, pinHash, now, now)
      );
      created.push({
        id,
        role: p.role,
        displayName,
        avatar,
        color,
        isActive: true,
      });
    }

    try {
      await this.db.batch(statements);
    } catch (err) {
      // Only say "already done" if it is: someone else finished setup first.
      if (await this.isSetupDone()) {
        throw new AppError(409, 'SETUP_DONE', MESSAGES.setupAlreadyDone);
      }
      throw err;
    }
    return created;
  }

  /** For putting a backup into a brand new site, where nobody can log in yet. */
  async requireEmptySite(setupCode: unknown): Promise<void> {
    if (!(await verifySecretCode(safeTrim(setupCode), this.setupCode))) {
      throw new AppError(403, 'BAD_SETUP_CODE', MESSAGES.badSetupCode);
    }
    if (await this.isSetupDone()) {
      throw new AppError(409, 'SETUP_DONE', MESSAGES.setupAlreadyDone);
    }
  }

  private async isSetupDone(): Promise<boolean> {
    const row = await this.db
      .prepare('SELECT id FROM setup_state WHERE id = 1')
      .first<{ id: number }>();
    return row !== null;
  }

  async recoverAdminPin(recoveryCode: unknown, newPin: unknown, now = Date.now()): Promise<{ ok: true }> {
    const cleanCode = safeTrim(recoveryCode);
    if (!(await verifySecretCode(cleanCode, this.recoveryCode))) {
      throw new AppError(403, 'BAD_RECOVERY_CODE', MESSAGES.badRecoveryCode);
    }
    if (!isValidPin(newPin)) {
      throw new AppError(400, 'INVALID_PIN', MESSAGES.invalidPinFormat);
    }

    const codeHash = await sha256Hex(cleanCode);
    const used = await this.db
      .prepare('SELECT code_hash FROM used_codes WHERE code_hash = ?')
      .bind(codeHash)
      .first<{ code_hash: string }>();
    if (used) {
      throw new AppError(409, 'CODE_ALREADY_USED', 'That reset code was already used.');
    }

    const admin = await this.db
      .prepare("SELECT id FROM accounts WHERE role = 'admin'")
      .first<{ id: string }>();
    if (!admin) {
      throw new AppError(404, 'NOT_FOUND', MESSAGES.notFound);
    }

    const salt = randomSaltHex();
    const pinHash = await hashPin(newPin, salt, this.pinSecret);

    try {
      await this.db.batch([
        this.db
          .prepare("INSERT INTO used_codes (code_hash, purpose, used_at) VALUES (?, 'recovery', ?)")
          .bind(codeHash, now),
        this.db
          .prepare(
            'UPDATE accounts SET pin_salt = ?, pin_hash = ?, is_active = 1, pin_reset_notice = 0, auth_version = auth_version + 1, updated_at = ? WHERE id = ?'
          )
          .bind(salt, pinHash, now, admin.id),
        this.db.prepare('DELETE FROM sessions WHERE account_id = ?').bind(admin.id),
        this.db.prepare('DELETE FROM login_attempts WHERE account_id = ?').bind(admin.id),
      ]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/UNIQUE|PRIMARY KEY|CONSTRAINT/i.test(msg)) {
        throw new AppError(409, 'CODE_ALREADY_USED', 'That reset code was already used.');
      }
      throw err;
    }

    return { ok: true };
  }

  async login(
    input: { accountId: unknown; pin: unknown; deviceId: unknown },
    now = Date.now(),
    replacesTokens: readonly string[] = []
  ): Promise<LoginResult> {
    if (!isValidPin(input?.pin)) {
      throw new AppError(400, 'INVALID_PIN', MESSAGES.invalidPinFormat);
    }
    const accountId = safeTrim(input?.accountId);
    if (!accountId) {
      throw new AppError(404, 'NOT_FOUND', MESSAGES.notFound);
    }
    const deviceId = safeTrim(input?.deviceId);
    if (!deviceId || deviceId.length > MAX_DEVICE_LEN) {
      throw new AppError(400, 'MISSING_DEVICE', MESSAGES.badDevice);
    }

    const account = await this.db
      .prepare(
        `SELECT id, role, display_name, avatar, color, pin_salt, pin_hash, is_active, pin_reset_notice, auth_version,
                last_seen_at, previous_seen_at,
                EXISTS (SELECT 1 FROM known_phones WHERE account_id = accounts.id AND device_id = ?) AS is_known_phone
         FROM accounts WHERE id = ?`
      )
      .bind(deviceId, accountId)
      .first<AccountRow & { is_known_phone: number }>();

    if (!account) {
      throw new AppError(404, 'NOT_FOUND', MESSAGES.notFound);
    }
    if (account.is_active !== 1) {
      throw new AppError(403, 'ACCOUNT_OFF', MESSAGES.accountOff);
    }

    // A phone they've logged in on before never waits, so nobody can lock a kid out of their own phone.
    const isKnownPhone = account.is_known_phone === 1;
    const tries = isKnownPhone ? null : await this.claimTry(account.id, now);

    const candidateHash = await hashPin(input.pin, account.pin_salt, this.pinSecret);
    if (!timingSafeEqualHex(candidateHash, account.pin_hash)) {
      if (!tries) throw new AppError(401, 'WRONG_PIN', MESSAGES.wrongPin());
      if (tries.locked_until !== null) throw this.waitError(tries.locked_until, now);
      const triesLeft = TRIES_BEFORE_WAIT - (tries.failed_count % TRIES_BEFORE_WAIT);
      throw new AppError(401, 'WRONG_PIN', MESSAGES.wrongPin(triesLeft), { triesLeft });
    }

    const token = randomToken();
    const tokenHash = await sha256Hex(token);
    const pinWasReset = account.pin_reset_notice === 1;
    const lastHereAt = lastHere(account, now);
    const replacesHashes = JSON.stringify(await Promise.all(replacesTokens.map(sha256Hex)));

    // The new login is only created if the PIN and account are still the ones we
    // checked. Everything after it depends on it existing, so a login that loses
    // to a PIN reset changes nothing and leaves the old login alone.
    const ifLoggedIn = 'EXISTS (SELECT 1 FROM sessions WHERE token_hash = ?)';
    const [inserted] = await this.db.batch([
      this.db
        .prepare(
          `INSERT INTO sessions (token_hash, account_id, device_id, created_at, expires_at)
           SELECT ?, id, ?, ?, ? FROM accounts
           WHERE id = ? AND auth_version = ? AND is_active = 1`
        )
        .bind(tokenHash, deviceId, now, now + SESSION_TTL_MS, account.id, account.auth_version),
      // One login per person per device, plus whoever was logged in here before.
      // A login made moments ago is this same tap twice: the phone may keep either
      // reply, so both must work. The spare goes at the next login here.
      this.db
        .prepare(
          `DELETE FROM sessions
           WHERE ((account_id = ? AND device_id = ? AND created_at <= ?) OR token_hash IN (SELECT value FROM json_each(?)))
             AND token_hash <> ? AND ${ifLoggedIn}`
        )
        .bind(account.id, deviceId, now - REPEAT_WINDOW_MS, replacesHashes, tokenHash, tokenHash),
      this.db
        .prepare(`INSERT OR IGNORE INTO known_phones (account_id, device_id) SELECT ?, ? WHERE ${ifLoggedIn}`)
        .bind(account.id, deviceId, tokenHash),
      // A phone that never waits leaves the count alone, or a kid logging in would hand a guesser more tries.
      ...(isKnownPhone
        ? []
        : [
            this.db
              .prepare(`DELETE FROM login_attempts WHERE account_id = ? AND ${ifLoggedIn}`)
              .bind(account.id, tokenHash),
          ]),
      this.db
        .prepare(
          `UPDATE accounts SET
             previous_seen_at = CASE WHEN last_seen_at <= ? THEN last_seen_at ELSE previous_seen_at END,
             last_seen_at = ?,
             pin_reset_notice = 0
           WHERE id = ? AND ${ifLoggedIn}`
        )
        .bind(now - VISIT_GAP_MS, now, account.id, tokenHash),
      // Cleanup runs only here, never on a wrong PIN.
      ...this.cleanupStatements(now),
    ]);
    if (!inserted?.meta.changes) {
      throw new AppError(409, 'TRY_AGAIN', MESSAGES.tryAgain);
    }

    const pub = toPublicAccount(account);
    return {
      ok: true,
      token,
      account: pub,
      welcome: {
        displayName: pub.displayName,
        avatar: pub.avatar,
        color: pub.color,
        lastHereAt,
      },
      pinWasReset,
      message: pinWasReset ? MESSAGES.pinWasReset : MESSAGES.welcomeBack(pub.displayName),
    };
  }

  /**
   * Counts a try from a new phone in one atomic statement BEFORE checking the PIN, so tries
   * sent at the same moment each count. No row back means new phones still have to wait.
   */
  private async claimTry(
    accountId: string,
    now: number
  ): Promise<{ failed_count: number; locked_until: number | null }> {
    const claim = await this.db
      .prepare(
        `INSERT INTO login_attempts (account_id, failed_count, locked_until, updated_at)
         VALUES (?1, 1, NULL, ?2)
         ON CONFLICT (account_id) DO UPDATE SET
           failed_count = CASE WHEN updated_at <= ?3 THEN 1 ELSE failed_count + 1 END,
           locked_until = CASE
             WHEN updated_at <= ?3 OR (failed_count + 1) % ?4 <> 0 THEN NULL
             WHEN failed_count + 1 = ?4 THEN ?5
             ELSE ?6
           END,
           updated_at = ?2
         WHERE locked_until IS NULL OR locked_until <= ?2
         RETURNING failed_count, locked_until`
      )
      .bind(accountId, now, now - TRY_WINDOW_MS, TRIES_BEFORE_WAIT, now + FIRST_WAIT_MS, now + LATER_WAIT_MS)
      .first<{ failed_count: number; locked_until: number | null }>();
    if (claim) return claim;

    const lock = await this.db
      .prepare('SELECT locked_until FROM login_attempts WHERE account_id = ?')
      .bind(accountId)
      .first<{ locked_until: number | null }>();
    throw this.waitError(lock?.locked_until ?? now, now);
  }

  private waitError(until: number, now: number): AppError {
    const secondsLeft = Math.max(1, Math.ceil((until - now) / 1000));
    return new AppError(429, 'LOCKED', MESSAGES.locked(secondsLeft), {
      triesLeft: 0,
      lockedSecondsLeft: secondsLeft,
    });
  }

  /** Ends every login the phone sent, not only the first one found. */
  async logout(tokens: readonly string[]): Promise<void> {
    if (tokens.length === 0) return;
    const hashes = JSON.stringify(await Promise.all(tokens.map(sha256Hex)));
    await this.db
      .prepare('DELETE FROM sessions WHERE token_hash IN (SELECT value FROM json_each(?))')
      .bind(hashes)
      .run();
  }

  /** Swaps logins in one step. A wrong PIN leaves the current person logged in. */
  async switchPerson(
    oldTokens: readonly string[],
    input: { newAccountId: unknown; pin: unknown; deviceId: unknown },
    now = Date.now()
  ): Promise<LoginResult> {
    return this.login(
      { accountId: input?.newAccountId, pin: input?.pin, deviceId: input?.deviceId },
      now,
      oldTokens
    );
  }

  /**
   * Tiny auth check for every request: one read. It also writes at most once every
   * 10 minutes per person, to keep "last here" right and keep them logged in.
   */
  async whoami(token: string | null, now = Date.now()): Promise<WhoAmI | null> {
    if (!token) return null;
    const tokenHash = await sha256Hex(token);
    const row = await this.db
      .prepare(
        `SELECT a.id, a.role, a.is_active, a.display_name, a.avatar, a.color,
                a.last_seen_at, a.previous_seen_at, a.pin_reset_at, s.expires_at
         FROM sessions s
         INNER JOIN accounts a ON a.id = s.account_id
         WHERE s.token_hash = ? AND s.expires_at > ?`
      )
      .bind(tokenHash, now)
      .first<{
        id: string;
        role: Role;
        is_active: number;
        display_name: string;
        avatar: string;
        color: string;
        last_seen_at: number | null;
        previous_seen_at: number | null;
        pin_reset_at: number | null;
        expires_at: number;
      }>();

    if (!row) return null;

    const lastSeen = row.last_seen_at ?? 0;
    if (row.is_active === 1) {
      await this.recordActivity(row.id, tokenHash, now, {
        seen: lastSeen <= now - SEEN_THROTTLE_MS,
        renew: row.expires_at <= now + SESSION_TTL_MS - SESSION_RENEW_MS,
      });
    }

    return {
      id: row.id,
      role: row.role,
      isActive: row.is_active === 1,
      displayName: row.display_name,
      avatar: row.avatar,
      color: row.color,
      lastHereAt: lastHere(row, now),
      pinResetAt: row.pin_reset_at,
    };
  }

  /** Safe to repeat: requests arriving together can't count as two visits. */
  private async recordActivity(
    accountId: string,
    tokenHash: string,
    now: number,
    due: { seen: boolean; renew: boolean }
  ): Promise<void> {
    const statements = [];
    if (due.seen) {
      statements.push(
        this.db
          .prepare(
            `UPDATE accounts SET
               previous_seen_at = CASE WHEN last_seen_at <= ? THEN last_seen_at ELSE previous_seen_at END,
               last_seen_at = ?
             WHERE id = ? AND (last_seen_at IS NULL OR last_seen_at <= ?)`
          )
          .bind(now - VISIT_GAP_MS, now, accountId, now - SEEN_THROTTLE_MS)
      );
    }
    if (due.renew) {
      statements.push(
        this.db
          .prepare('UPDATE sessions SET expires_at = ? WHERE token_hash = ? AND expires_at < ?')
          .bind(now + SESSION_TTL_MS, tokenHash, now + SESSION_TTL_MS)
      );
    }
    if (statements.length === 0) return;
    try {
      await this.db.batch(statements);
    } catch (err) {
      logProblem('accounts last-here', err);
      // Bookkeeping only. A failed write here must never log anyone out.
    }
  }

  async updateOwnLook(
    actor: WhoAmI,
    patch: { avatar?: unknown; color?: unknown },
    now = Date.now()
  ): Promise<PublicAccount> {
    const avatar = optionalField(patch?.avatar, MESSAGES.badAvatar);
    const color = optionalField(patch?.color, MESSAGES.badColor);
    return this.applyProfilePatch(actor.id, null, avatar, color, now);
  }

  /** Changes only the given fields in one statement, so edits made at the same moment both stick. */
  private async applyProfilePatch(
    id: string,
    displayName: string | null,
    avatar: string | null,
    color: string | null,
    now: number
  ): Promise<PublicAccount> {
    if (displayName === null && avatar === null && color === null) {
      throw new AppError(400, 'NOTHING_TO_CHANGE', MESSAGES.nothingToChange);
    }
    const row = await this.db
      .prepare(
        `UPDATE accounts SET
           display_name = COALESCE(?, display_name),
           avatar = COALESCE(?, avatar),
           color = COALESCE(?, color),
           updated_at = ?
         WHERE id = ?
         RETURNING id, role, display_name, avatar, color, is_active`
      )
      .bind(displayName, avatar, color, now, id)
      .first<AccountRow>();
    if (!row) {
      throw new AppError(404, 'NOT_FOUND', MESSAGES.notFound);
    }
    return toPublicAccount(row);
  }

  async adminAddKid(
    input: { id?: unknown; displayName: unknown; avatar: unknown; color: unknown; pin: unknown },
    now = Date.now()
  ): Promise<PublicAccount> {
    if (!isValidPin(input?.pin)) {
      throw new AppError(400, 'INVALID_PIN', MESSAGES.invalidPinFormat);
    }
    const displayName = cleanText(input?.displayName);
    const avatar = cleanText(input?.avatar);
    const color = cleanText(input?.color);
    if (
      !displayName ||
      !avatar ||
      !color ||
      displayName.length > MAX_FIELD_LEN ||
      avatar.length > MAX_FIELD_LEN ||
      color.length > MAX_FIELD_LEN
    ) {
      throw new AppError(400, 'INVALID_PROFILE', 'Each person needs a name, picture, and color.');
    }

    const givenId = cleanNewId(input?.id);
    const id = givenId ?? randomId('kid');
    const salt = randomSaltHex();
    const pinHash = await hashPin(input.pin, salt, this.pinSecret);

    // Checks for a double tap and a free spot, and adds the person, in one statement,
    // so two taps at the same moment can't both get through.
    const sameTap = `role = 'kid' AND display_name = ? AND avatar = ? AND color = ?
                     AND created_at > ? AND id = COALESCE(?, id)`;
    const tapKey = [displayName, avatar, color, now - REPEAT_WINDOW_MS, givenId];
    let added: { id: string } | null;
    try {
      added = await this.db
        .prepare(
          `INSERT INTO accounts (
            id, role, display_name, avatar, color, pin_salt, pin_hash,
            is_active, pin_reset_notice, created_at, updated_at
          )
          SELECT ?, 'kid', ?, ?, ?, ?, ?, 1, 0, ?, ?
          WHERE NOT EXISTS (SELECT 1 FROM accounts WHERE ${sameTap})
            AND (SELECT COUNT(*) FROM accounts) < ?
          RETURNING id`
        )
        .bind(id, displayName, avatar, color, salt, pinHash, now, now, ...tapKey, MAX_ACCOUNTS)
        .first<{ id: string }>();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/UNIQUE|PRIMARY KEY|CONSTRAINT/i.test(msg)) {
        throw new AppError(409, 'DUPLICATE_ID', MESSAGES.duplicateId);
      }
      throw err;
    }
    if (added) {
      return { id, role: 'kid', displayName, avatar, color, isActive: true };
    }

    // Second tap: hand back the person the first tap made, if the PIN matches too.
    const twin = await this.db
      .prepare(
        `SELECT id, role, display_name, avatar, color, is_active, pin_salt, pin_hash
         FROM accounts WHERE ${sameTap} ORDER BY created_at DESC LIMIT 1`
      )
      .bind(...tapKey)
      .first<AccountRow>();
    if (!twin) throw new AppError(409, 'SITE_FULL', MESSAGES.siteFull);
    if (!timingSafeEqualHex(await hashPin(input.pin, twin.pin_salt, this.pinSecret), twin.pin_hash)) {
      throw new AppError(409, 'JUST_ADDED', MESSAGES.justAdded);
    }
    return toPublicAccount(twin);
  }

  /** Undo for a person added by mistake. Anyone who has ever logged in can only be turned off. */
  async adminRemoveUnused(id: string): Promise<{ ok: true }> {
    let removed: { id: string } | null = null;
    try {
      removed = await this.db
        .prepare("DELETE FROM accounts WHERE id = ? AND role = 'kid' AND last_seen_at IS NULL RETURNING id")
        .bind(id)
        .first<{ id: string }>();
    } catch (err) {
      // Another module already keeps something for this person.
      const msg = err instanceof Error ? err.message : String(err);
      if (!/FOREIGN KEY|CONSTRAINT/i.test(msg)) throw err;
    }
    if (removed) return { ok: true };

    const person = await this.db
      .prepare('SELECT id FROM accounts WHERE id = ?')
      .bind(id)
      .first<{ id: string }>();
    if (!person) {
      throw new AppError(404, 'NOT_FOUND', MESSAGES.notFound);
    }
    throw new AppError(409, 'PERSON_IN_USE', MESSAGES.personInUse);
  }

  async adminEditPerson(
    id: string,
    patch: { displayName?: unknown; avatar?: unknown; color?: unknown },
    now = Date.now()
  ): Promise<PublicAccount> {
    const displayName = optionalField(patch?.displayName, MESSAGES.badName);
    const avatar = optionalField(patch?.avatar, MESSAGES.badAvatar);
    const color = optionalField(patch?.color, MESSAGES.badColor);
    return this.applyProfilePatch(id, displayName, avatar, color, now);
  }

  async adminResetPin(id: string, newPin: unknown, now = Date.now()): Promise<{ ok: true }> {
    if (!isValidPin(newPin)) {
      throw new AppError(400, 'INVALID_PIN', MESSAGES.invalidPinFormat);
    }
    const existing = await this.db
      .prepare('SELECT id FROM accounts WHERE id = ?')
      .bind(id)
      .first<{ id: string }>();
    if (!existing) {
      throw new AppError(404, 'NOT_FOUND', MESSAGES.notFound);
    }

    const salt = randomSaltHex();
    const pinHash = await hashPin(newPin, salt, this.pinSecret);

    await this.db.batch([
      this.db
        .prepare(
          `UPDATE accounts SET pin_salt = ?, pin_hash = ?, pin_reset_notice = (role = 'kid'), pin_reset_at = ?, auth_version = auth_version + 1, updated_at = ? WHERE id = ?`
        )
        .bind(salt, pinHash, now, now, id),
      this.db.prepare('DELETE FROM sessions WHERE account_id = ?').bind(id),
      this.db.prepare('DELETE FROM login_attempts WHERE account_id = ?').bind(id),
    ]);

    return { ok: true };
  }

  /** Lets new phones try again right away. Phones they already use never wait. */
  async adminUnlock(id: string): Promise<{ ok: true }> {
    const person = await this.db
      .prepare('SELECT id FROM accounts WHERE id = ?')
      .bind(id)
      .first<{ id: string }>();
    if (!person) {
      throw new AppError(404, 'NOT_FOUND', MESSAGES.notFound);
    }
    await this.db.prepare('DELETE FROM login_attempts WHERE account_id = ?').bind(id).run();
    return { ok: true };
  }

  async adminSetActive(id: string, isActive: unknown, now = Date.now()): Promise<PublicAccount> {
    // Only a real true or false. Never guess from missing or text values.
    if (typeof isActive !== 'boolean') {
      throw new AppError(400, 'INVALID_ACTIVE', MESSAGES.badActiveValue);
    }
    const existing = await this.db
      .prepare('SELECT id, role, display_name, avatar, color FROM accounts WHERE id = ?')
      .bind(id)
      .first<{ id: string; role: Role; display_name: string; avatar: string; color: string }>();
    if (!existing) {
      throw new AppError(404, 'NOT_FOUND', MESSAGES.notFound);
    }

    if (existing.role === 'admin' && !isActive) {
      throw new AppError(
        400,
        'CANNOT_DISABLE_ADMIN',
        'The grown-up spot cannot be turned off.'
      );
    }

    const val = isActive ? 1 : 0;

    // Their logins stay on file but open nothing while they are off, so the phone can
    // say "paused" instead of "log in". Turning them back on picks up where they were.
    // A login already in progress is refused because login re-checks is_active as it saves.
    await this.db
      .prepare('UPDATE accounts SET is_active = ?, updated_at = ? WHERE id = ?')
      .bind(val, now, id)
      .run();

    return {
      id: existing.id,
      role: existing.role,
      displayName: existing.display_name,
      avatar: existing.avatar,
      color: existing.color,
      isActive,
    };
  }

  async cleanupExpired(now = Date.now()): Promise<{ sessionsDeleted: number; attemptsDeleted: number }> {
    const [sRes, aRes] = await this.db.batch(this.cleanupStatements(now));
    return {
      sessionsDeleted: sRes?.meta?.changes ?? 0,
      attemptsDeleted: aRes?.meta?.changes ?? 0,
    };
  }

  private cleanupStatements(now: number) {
    return [
      this.db.prepare('DELETE FROM sessions WHERE expires_at <= ?').bind(now),
      this.db
        .prepare('DELETE FROM login_attempts WHERE updated_at <= ?')
        .bind(now - TRY_WINDOW_MS),
    ];
  }
}
