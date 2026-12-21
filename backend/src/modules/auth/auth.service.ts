import bcrypt from "bcrypt";
import { getPool } from "../../db/pool.js";
import { HttpError } from "../../middleware/errorHandler.js";
import { signAuthToken, type AuthUser, type UserRole } from "../../middleware/auth.js";
import type { LoginInput, SignupInput } from "./auth.schema.js";

const BCRYPT_ROUNDS = 12;

interface UserRow {
  id: string;
  email: string;
  name: string;
  password_hash: string;
  role: UserRole;
  created_at: Date;
}

export interface AuthRepository {
  findByEmail(email: string): Promise<UserRow | null>;
  createFan(input: { email: string; name: string; passwordHash: string }): Promise<UserRow>;
}

const pgAuthRepository: AuthRepository = {
  async findByEmail(email: string): Promise<UserRow | null> {
    const result = await getPool().query<UserRow>(
      `SELECT id, email, name, password_hash, role, created_at
       FROM users
       WHERE email = $1`,
      [email]
    );
    return result.rows[0] ?? null;
  },

  async createFan({ email, name, passwordHash }): Promise<UserRow> {
    const result = await getPool().query<UserRow>(
      `INSERT INTO users (email, name, password_hash, role)
       VALUES ($1, $2, $3, 'fan')
       RETURNING id, email, name, password_hash, role, created_at`,
      [email, name, passwordHash]
    );
    return result.rows[0];
  },
};

function toPublicUser(row: UserRow): AuthUser {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    role: row.role,
  };
}

export interface AuthResult {
  token: string;
  user: AuthUser;
}

export function createAuthService(repo: AuthRepository = pgAuthRepository) {
  return {
    async signup(input: SignupInput): Promise<AuthResult> {
      const existing = await repo.findByEmail(input.email);
      if (existing) {
        throw new HttpError(409, "email_exists", "An account with this email already exists");
      }

      const passwordHash = await bcrypt.hash(input.password, BCRYPT_ROUNDS);
      let created: UserRow;
      try {
        created = await repo.createFan({
          email: input.email,
          name: input.name,
          passwordHash,
        });
      } catch (err) {
        // Handle concurrent duplicate-email inserts via DB UNIQUE constraint (23505).
        if (err && typeof err === "object" && "code" in err && err.code === "23505") {
          throw new HttpError(409, "email_exists", "An account with this email already exists");
        }
        throw err;
      }

      const user = toPublicUser(created);
      return { token: signAuthToken(user), user };
    },

    async login(input: LoginInput): Promise<AuthResult> {
      const existing = await repo.findByEmail(input.email);
      if (!existing) {
        // Generic error to prevent user enumeration.
        throw new HttpError(401, "invalid_credentials", "Invalid email or password");
      }

      const match = await bcrypt.compare(input.password, existing.password_hash);
      if (!match) {
        throw new HttpError(401, "invalid_credentials", "Invalid email or password");
      }

      const user = toPublicUser(existing);
      return { token: signAuthToken(user), user };
    },
  };
}
