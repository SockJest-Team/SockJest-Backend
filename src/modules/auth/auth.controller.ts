import {
  Controller,
  Post,
  Body,
  Get,
  Req,
  UseGuards,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { AuthService } from './auth.service';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { RefreshDto } from './dto/refresh.dto';
import { RecuperarContrasenaDto } from './dto/recuperar-contrasena.dto';
import { Request } from 'express';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { AuthenticatedRequest } from '../../common/interfaces/authenticated-request.interface';

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('register')
  register(@Body() dto: RegisterDto) {
    return this.authService.register(dto);
  }

  @Post('login')
  login(@Body() dto: LoginDto, @Req() req: Request) {
    return this.authService.login(dto, req);
  }

  /**
   * Paso 1 de la recuperación: envía el código OTP (6 dígitos) al correo.
   * Los pasos 2 y 3 (verificar código + nueva contraseña) los hace el
   * frontend directo con Supabase (verifyOTP + updateUser).
   */
  @Post('recuperar-contrasena')
  @HttpCode(HttpStatus.OK)
  recuperarContrasena(@Body() dto: RecuperarContrasenaDto) {
    return this.authService.solicitarRecuperacion(dto.correo);
  }

  /**
   * Primer login con Google: crea la fila en `usuarios` y el rol Comprador
   * si aún no existen (la cuenta de Supabase Auth ya la creó el redirect).
   */
  @UseGuards(JwtAuthGuard)
  @Post('sincronizar-oauth')
  @HttpCode(HttpStatus.OK)
  sincronizarOauth(@Req() req: AuthenticatedRequest) {
    return this.authService.sincronizarOauth(req.user.userId);
  }

  @Post('refresh')
  refresh(@Body() dto: RefreshDto) {
    return this.authService.refreshSession(dto.refresh_token);
  }

  @UseGuards(JwtAuthGuard)
  @Post('logout')
  @HttpCode(HttpStatus.OK)
  async logout(@Req() req: AuthenticatedRequest) {
    const authHeader = req.headers['authorization'] as string | undefined;
    const accessToken = authHeader?.startsWith('Bearer ')
      ? authHeader.slice(7)
      : undefined;
    await this.authService.logout(req.user.userId, accessToken);
    return { mensaje: 'Sesión cerrada correctamente.' };
  }

  @UseGuards(JwtAuthGuard)
  @Get('me')
  quienSoy(@Req() req: AuthenticatedRequest) {
    return this.authService.quienSoy(req.user.userId);
  }
}
