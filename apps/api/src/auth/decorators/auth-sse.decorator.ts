import { applyDecorators, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiUnauthorizedResponse, ApiForbiddenResponse, ApiQuery } from '@nestjs/swagger';
import { JwtSseAuthGuard } from '../guards/jwt-sse-auth.guard';
import { RolesGuard } from '../guards/roles.guard';
import { PermissionsGuard } from '../guards/permissions.guard';
import { Roles } from './roles.decorator';
import { Permissions } from './permissions.decorator';
import { RoleName, PermissionName } from '../../common/constants/roles.constants';

interface AuthSseOptions {
  roles?: RoleName[];
  permissions?: PermissionName[];
}

/**
 * Auth decorator for SSE endpoints that accepts JWT from header or query parameter
 *
 * This decorator should be used instead of @Auth() for SSE endpoints where
 * the EventSource API cannot set custom headers.
 *
 * Token can be provided via:
 * 1. Authorization header (Bearer token) - preferred
 * 2. Query parameter 'token' - fallback for EventSource
 *
 * @example
 * // Just authentication
 * @AuthSse()
 *
 * // With permissions
 * @AuthSse({ permissions: [PERMISSIONS.IMPORTS_READ] })
 */
export function AuthSse(options: AuthSseOptions = {}) {
  const decorators = [
    UseGuards(JwtSseAuthGuard, RolesGuard, PermissionsGuard),
    ApiBearerAuth('JWT-auth'),
    ApiQuery({
      name: 'token',
      required: false,
      description: 'JWT token (alternative to Authorization header for SSE)',
      type: String,
    }),
    ApiUnauthorizedResponse({ description: 'Unauthorized - Invalid or missing token' }),
    ApiForbiddenResponse({ description: 'Forbidden - Insufficient permissions' }),
  ];

  if (options.roles && options.roles.length > 0) {
    decorators.push(Roles(...options.roles));
  }

  if (options.permissions && options.permissions.length > 0) {
    decorators.push(Permissions(...options.permissions));
  }

  return applyDecorators(...decorators);
}
