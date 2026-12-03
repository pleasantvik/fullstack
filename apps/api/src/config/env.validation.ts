import { plainToInstance, Transform } from "class-transformer";
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsNotEmpty,
  Matches,
  Max,
  Min,
  MinLength,
  validateSync,
} from "class-validator";

export enum NodeEnv {
  Development = "development",
  Production = "production",
  Test = "test",
}
export enum LogLevel {
  Error = "error",
  Warn = "warn",
  Info = "info",
  Debug = "debug",
  Trace = "trace",
  Silent = "silent",
  Fatal = "fatal",
}

// The manifest. Every environment variable this service requires, with the
// shape it must have. Nothing reads configuration that isn't declared here.
//
// Defaults matter: a variable with one is optional, a variable without one is
// mandatory. DATABASE_URL has no default, so its absence stops the process.
export class EnvironmentVariables {
  @IsEnum(NodeEnv)
  NODE_ENV: NodeEnv = NodeEnv.Development;

  @IsInt()
  @Min(1)
  @Max(65535)
  PORT: number = 3000;

  @IsNotEmpty()
  @Matches(/^postgresql:\/\/.+/, {
    message: "DATABASE_URL must be a postgresql:// connection string",
  })
  DATABASE_URL: string;

  @IsEnum(LogLevel)
  LOG_LEVEL: LogLevel = LogLevel.Info;

  // No default, deliberately. A default would live in a public repo, letting
  // anyone forge a token for any user - and the app would start normally, which
  // is what makes it worse than a missing variable.
  //
  // 32 is a floor, not a target. The signature is an HMAC, and checking a
  // guessed secret costs one cheap hash - there is no argon2 in the way, so a
  // short secret makes the password hashing irrelevant. Generate, never type:
  //   node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
  @IsNotEmpty()
  @MinLength(32)
  JWT_SECRET: string;

  // Format is checked by @nestjs/jwt at sign time, not here, so an unparseable
  // value fails on the first login rather than at boot. A deliberate gap in the
  // fail-fast guarantee: tighten with @Matches if it ever bites.
  @IsNotEmpty()
  JWT_ACCESS_TTL: string = "15m";

  // How long a refresh token stays valid. Long, because a refresh token CAN be
  // revoked - unlike an access token, it is a row in refresh_tokens.
  //
  // Not a session limit. Every refresh issues a new token with a fresh 7 days,
  // so the window slides: this is seven days of INACTIVITY, and someone who
  // opens the app weekly is never logged out.
  //
  // Known gap: a thief who keeps refreshing slides the window too. Reuse
  // detection catches them the moment the real user refreshes - but if that
  // user has walked away, nothing collides. The usual fix is a second,
  // absolute lifetime on the token chain. Not built.
  @IsNotEmpty()
  JWT_REFRESH_TTL: string = "7d";

  // The one origin allowed to read this API's responses from a browser.
  //
  // The default is safe because it fails CLOSED: forget to set this in
  // production and the real frontend is refused - loudly broken, fixed in
  // minutes. A default of "*" would fail OPEN, and nobody would ever notice.
  //
  // The regex rejects a trailing slash. Browsers never send one in the Origin
  // header, so "http://localhost:5173/" would never match and every request
  // would be refused while the config looked plainly correct.
  @IsNotEmpty()
  @Matches(/^https?:\/\/[^/\s]+$/, {
    message:
      "WEB_ORIGIN must be an origin - scheme://host[:port], with no path and no trailing slash",
  })
  WEB_ORIGIN: string = "http://localhost:5173";

  // Exists only because httpyac's cookie jar follows RFC 6265 to the letter and
  // will not send a Secure cookie over plain http - even to localhost. Browsers
  // grant localhost an exception; tools do not. Set COOKIE_SECURE=false in a
  // LOCAL .env only.
  //
  // Reads the raw string rather than relying on implicit conversion, which would
  // turn "false" into true. And only the exact string "false" disables it - a
  // typo, an empty value or an absent variable all stay secure.
  @Transform(({ obj }: { obj: Record<string, unknown> }) => obj.COOKIE_SECURE !== "false")
  @IsBoolean()
  COOKIE_SECURE: boolean = true;
}

// Runs during module initialisation - before the HTTP server binds a port.
// Throwing here stops the process, which is the entire point of the increment.
export function validate(raw: Record<string, unknown>): EnvironmentVariables {
  // `PORT=` in a .env sets PORT to "", which is not the same as leaving it out:
  // defaults apply only to absent variables, so "" fails further down with a
  // misleading message ("must not be less than 1"). Caught first, with the fix
  // in the error. new EnvironmentVariables() lists every declared field - with
  // ES2023 class fields, even those without a default exist as own properties.
  const empty = Object.keys(new EnvironmentVariables()).filter(
    (name) => raw[name] === "",
  );
  if (empty.length > 0) {
    throw new Error(
      `Set but empty: ${empty.join(", ")}.\n` +
        `  An empty value is not the same as unset - defaults apply only when a\n` +
        `  variable is absent. Comment the line out of .env to use the default,\n` +
        `  or give it a value.\n`,
    );
  }

  // enableImplicitConversion turns PORT="3000" into the number 3000. Every
  // environment variable is a string; converting once at the boundary means
  // nothing downstream has to remember to parse it.
  const parsed = plainToInstance(EnvironmentVariables, raw, {
    enableImplicitConversion: true,
  });

  const errors = validateSync(parsed, { skipMissingProperties: false });

  if (errors.length > 0) {
    const detail = errors
      .map(
        (e) =>
          `  ${e.property}: ${Object.values(e.constraints ?? {}).join(", ")}`,
      )
      .join("\n");

    throw new Error(`Invalid environment configuration:\n${detail}\n`);
  }

  return parsed;
}
