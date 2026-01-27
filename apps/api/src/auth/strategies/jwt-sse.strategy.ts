import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy, StrategyOptions } from 'passport-jwt';
import { Request } from 'express';
import { AuthService } from '../auth.service';
import { AuthenticatedUser } from '../interfaces/authenticated-user.interface';
import { JwtPayload } from './jwt.strategy';

/**
 * JWT extraction function that tries both Authorization header and query parameter
 * This is needed for SSE endpoints where EventSource cannot set custom headers
 */
const extractJwtFromHeaderOrQuery = (req: Request): string | null => {
  // First, try the standard Authorization header
  const fromHeader = ExtractJwt.fromAuthHeaderAsBearerToken()(req);
  if (fromHeader) {
    return fromHeader;
  }

  // Fallback to query parameter for SSE connections
  if (req.query && typeof req.query.token === 'string') {
    return req.query.token;
  }

  return null;
};

/**
 * JWT authentication strategy for SSE endpoints
 *
 * This strategy accepts JWT tokens from either:
 * 1. Authorization header (standard Bearer token) - preferred
 * 2. Query parameter 'token' - fallback for EventSource/SSE
 *
 * SSE endpoints need this because the browser's EventSource API
 * does not support setting custom headers.
 */
@Injectable()
export class JwtSseStrategy extends PassportStrategy(Strategy, 'jwt-sse') {
  constructor(
    private readonly configService: ConfigService,
    private readonly authService: AuthService,
  ) {
    super({
      jwtFromRequest: extractJwtFromHeaderOrQuery,
      ignoreExpiration: false,
      secretOrKey: configService.get<string>('jwt.secret') || 'fallback-secret',
      passReqToCallback: false,
    } as StrategyOptions);
  }

  /**
   * Validates the JWT payload and returns the user object
   * This method is called after the JWT signature is verified
   */
  async validate(payload: JwtPayload): Promise<AuthenticatedUser> {
    const user = await this.authService.validateJwtPayload(payload);

    if (!user) {
      throw new UnauthorizedException('Invalid token');
    }

    return user;
  }
}
