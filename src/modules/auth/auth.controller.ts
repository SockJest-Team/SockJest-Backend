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
import { Throttle } from '@nestjs/throttler';
import { AuthService } from './auth.service';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { RefreshDto } from './dto/refresh.dto';
import { RecuperarContrasenaDto } from './dto/recuperar-contrasena.dto';
import { RecuperarVerificarDto } from './dto/recuperar-verificar.dto';
import { SincronizarOauthDto } from './dto/sincronizar-oauth.dto';
import { Request } from 'express';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { AuthenticatedRequest } from '../../common/interfaces/authenticated-request.interface';

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('register')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  register(@Body() dto: RegisterDto) {
    return this.authService.register(dto);
  }

  @Post('login')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  login(@Body() dto: LoginDto, @Req() req: Request) {
    return this.authService.login(dto, req);
  }

  @Post('recuperar-contrasena')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  recuperarContrasena(@Body() dto: RecuperarContrasenaDto) {
    return this.authService.solicitarRecuperacion(dto.correo);
  }

  @Post('recuperar-contrasena/verificar')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  verificarRecuperacion(@Body() dto: RecuperarVerificarDto) {
    return this.authService.verificarYRestablecer(dto);
  }

  @UseGuards(JwtAuthGuard)
  @Post('verificar-oauth')
  @HttpCode(HttpStatus.OK)
  verificarOauth(@Req() req: AuthenticatedRequest) {
    return this.authService.verificarOauth(req.user.userId);
  }

  @UseGuards(JwtAuthGuard)
  @Post('sincronizar-oauth')
  @HttpCode(HttpStatus.OK)
  sincronizarOauth(
    @Req() req: AuthenticatedRequest,
    @Body() dto: SincronizarOauthDto,
  ) {
    return this.authService.sincronizarOauth(req.user.userId, dto?.rol);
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
