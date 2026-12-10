import {
  Injectable,
  Inject,
  ConflictException,
  InternalServerErrorException,
  UnauthorizedException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { SupabaseClient } from '@supabase/supabase-js';
import { ConfigService } from '@nestjs/config';
import { createClient } from '@supabase/supabase-js';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { Request } from 'express';
import { Usuarios } from '../../entities/Usuarios';
import { Roles } from '../../entities/Roles';
import { UsuarioRoles } from '../../entities/UsuarioRoles';
import { Sesiones } from '../../entities/Sesiones';
import { UserRolesService } from '../../common/user-roles.service';
import { apiError } from '../../common/utils/api-error';
import { ErrorCodes } from '../../common/constants/error-codes';
import { limpiarIp } from '../../common/utils/ip.util';
import { EmailService } from '../email/email.service';
import { UsuariosService } from '../usuarios/usuarios.service';
import { RecuperarVerificarDto } from './dto/recuperar-verificar.dto';
import { createHash, randomInt } from 'crypto';
import type { Redis } from 'ioredis';
import { REDIS_CLIENT } from '../../config/redis.provider';

const TTL_CODIGO_RECUPERACION_S = 600;

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  private readonly codigosRecuperacion = new Map<
    string,
    { hash: string; expira: number }
  >();

  constructor(
    @Inject('SUPABASE_CLIENT') private readonly supabase: SupabaseClient,
    private readonly config: ConfigService,
    @Inject(REDIS_CLIENT) private readonly redis: Redis | null,
    @InjectRepository(Usuarios)
    private readonly usuariosRepo: Repository<Usuarios>,
    @InjectRepository(Roles) private readonly rolesRepo: Repository<Roles>,
    @InjectRepository(UsuarioRoles)
    private readonly usuarioRolesRepo: Repository<UsuarioRoles>,
    @InjectRepository(Sesiones)
    private readonly sesionesRepo: Repository<Sesiones>,
    private readonly userRolesService: UserRolesService,
    private readonly emailService: EmailService,
    private readonly usuariosService: UsuariosService,
  ) {}

  private clienteSesionEfimero(): SupabaseClient {
    return createClient(
      this.config.getOrThrow<string>('SUPABASE_URL'),
      this.config.getOrThrow<string>('SUPABASE_SERVICE_ROLE_KEY'),
    );
  }

  async register(dto: RegisterDto) {
    const existe = await this.usuariosRepo.findOneBy({ correo: dto.correo });
    if (existe) {
      throw apiError(
        HttpStatus.CONFLICT,
        ErrorCodes.CORREO_REGISTRADO,
        'Este correo ya tiene una cuenta.',
      );
    }

    const { data: authData, error } = await this.supabase.auth.admin.createUser(
      {
        email: dto.correo,
        password: dto.contraseña,
        email_confirm: true,
      },
    );

    if (error || !authData.user) {
      this.logger.error('Supabase createUser falló:', error?.message);
      throw apiError(
        HttpStatus.INTERNAL_SERVER_ERROR,
        ErrorCodes.ERROR_REGISTRO,
        'No pudimos crear tu cuenta. Intenta de nuevo.',
      );
    }
    const authUserId = authData.user.id;

    try {
      const nuevoUsuario = this.usuariosRepo.create({
        idUsuario: authUserId,
        nombreCompleto: dto.nombre_completo,
        correo: dto.correo,
        telefono: dto.telefono,
        estado: 'Activo',
      });
      await this.usuariosRepo.save(nuevoUsuario);

      const rol = await this.rolesRepo.findOneBy({
        nombreRol: dto.rol ?? 'Comprador',
      });
      if (!rol) {
        throw apiError(
          HttpStatus.INTERNAL_SERVER_ERROR,
          ErrorCodes.ERROR_REGISTRO,
          'Rol no configurado en la base de datos.',
        );
      }

      await this.usuarioRolesRepo.save(
        this.usuarioRolesRepo.create({
          idUsuario: authUserId,
          idRol: rol.idRol,
        }),
      );

      return {
        message: 'Usuario registrado correctamente',
        userId: authUserId,
      };
    } catch (dbError) {
      if (dbError instanceof Error && 'statusCode' in dbError) throw dbError;
      this.logger.error('Error en BD durante registro:', dbError);
      await this.supabase.auth.admin.deleteUser(authUserId);
      throw apiError(
        HttpStatus.INTERNAL_SERVER_ERROR,
        ErrorCodes.ERROR_REGISTRO,
        'No pudimos completar el registro. Intenta de nuevo.',
      );
    }
  }

  async login(dto: LoginDto, req: Request) {

    const clienteSesion = this.clienteSesionEfimero();
    const { data, error } = await clienteSesion.auth.signInWithPassword({
      email: dto.correo,
      password: dto.contraseña,
    });

    if (error || !data.session) {
      throw apiError(
        HttpStatus.UNAUTHORIZED,
        ErrorCodes.CREDENCIALES_INVALIDAS,
        'Correo o contraseña incorrectos. Verifica e intenta de nuevo.',
      );
    }

    const idUsuario = data.user.id;

    const usuario = await this.usuariosRepo.findOneBy({ idUsuario });
    if (!usuario || usuario.estado !== 'Activo') {
      await this.supabase.auth.admin.signOut(data.session.access_token);
      throw apiError(
        HttpStatus.FORBIDDEN,
        ErrorCodes.CUENTA_BLOQUEADA,
        usuario
          ? this.mensajePorEstado(usuario.estado)
          : 'Tu cuenta está eliminada o inactiva.',
        usuario
          ? {
              estado: usuario.estado,
              motivo: usuario.motivoEstado,
              fechaEstado: usuario.fechaEstado,
            }
          : undefined,
      );
    }

    const ip = limpiarIp(
      (req.headers['x-forwarded-for'] as string)?.split(',')[0] ||
        req.socket.remoteAddress,
    );
    const dispositivo = req.headers['user-agent'] || 'Desconocido';

    const nuevaSesion = this.sesionesRepo.create({
      idUsuario,
      ipAddress: ip,
      dispositivo,
      activa: true,
    });
    await this.sesionesRepo.save(nuevaSesion);

    await this.usuariosRepo.update(
      { idUsuario },
      { ultimaIp: ip, ultimoDispositivo: dispositivo },
    );

    return {
      access_token: data.session.access_token,
      refresh_token: data.session.refresh_token,
      userId: idUsuario,
    };
  }

  async refreshSession(refreshToken: string) {

    const clienteSesion = this.clienteSesionEfimero();
    const { data, error } = await clienteSesion.auth.refreshSession({
      refresh_token: refreshToken,
    });

    if (error || !data.session) {
      throw apiError(
        HttpStatus.UNAUTHORIZED,
        ErrorCodes.CREDENCIALES_INVALIDAS,
        'Tu sesión expiró. Inicia sesión nuevamente.',
      );
    }

    if (!data.user) {
      throw apiError(
        HttpStatus.UNAUTHORIZED,
        ErrorCodes.CREDENCIALES_INVALIDAS,
        'No se pudo renovar la sesión. Inicia sesión nuevamente.',
      );
    }

    return {
      access_token: data.session.access_token,
      refresh_token: data.session.refresh_token,
      userId: data.user.id,
    };
  }

  async quienSoy(userId: string) {
    const usuario = await this.usuariosRepo.findOneBy({ idUsuario: userId });
    if (!usuario) {
      throw apiError(
        HttpStatus.NOT_FOUND,
        ErrorCodes.CREDENCIALES_INVALIDAS,
        'Tu cuenta ya no está disponible. Inicia sesión nuevamente.',
      );
    }

    const roles = await this.userRolesService.getRolesByUsuario(userId);

    return {
      user: {
        id: usuario.idUsuario,
        nombre: usuario.nombreCompleto,
        email: usuario.correo,
        estado: usuario.estado,
        motivoEstado: usuario.motivoEstado,
        fechaEstado: usuario.fechaEstado,
        roles,
      },
    };
  }

  async solicitarRecuperacion(correo: string) {
    const respuestaGenerica = {
      mensaje:
        'Si el correo está registrado, recibirás un código de recuperación.',
    };

    try {
      const usuario = await this.usuariosRepo.findOneBy({ correo });
      if (!usuario || usuario.estado !== 'Activo') {
        return respuestaGenerica;
      }

      const codigo = String(randomInt(0, 1_000_000)).padStart(6, '0');
      const hash = createHash('sha256').update(codigo).digest('hex');

      await this.guardarCodigoRecuperacion(correo, hash);

      await this.emailService.correoCodigoRecuperacion(
        { email: usuario.correo, nombre: usuario.nombreCompleto },
        { codigo },
      );

      this.logger.log(`Código de recuperación enviado a ${correo}`);
    } catch (e) {

      this.logger.warn(
        `Recuperación para ${correo} no completada: ${
          e instanceof Error ? e.message : String(e)
        }`,
      );
    }

    return respuestaGenerica;
  }

  async sincronizarOauth(userId: string, rolElegido?: string) {
    const { data, error } = await this.supabase.auth.admin.getUserById(userId);
    if (error || !data?.user?.email) {
      throw apiError(
        HttpStatus.UNAUTHORIZED,
        ErrorCodes.CREDENCIALES_INVALIDAS,
        'No pudimos verificar tu cuenta de Google. Intenta de nuevo.',
      );
    }

    const existente = await this.usuariosRepo.findOneBy({ idUsuario: userId });
    if (!existente) {

      const ROLES_REGISTRO = ['Comprador', 'Subastador', 'Usuario'];
      if (!rolElegido || !ROLES_REGISTRO.includes(rolElegido)) {
        throw apiError(
          HttpStatus.BAD_REQUEST,
          ErrorCodes.REGISTRO_GOOGLE_INCOMPLETO,
          'Selecciona tu rol para completar el registro con Google.',
        );
      }

      const metadatos = data.user.user_metadata ?? {};
      const nombre =
        metadatos.full_name ??
        metadatos.name ??
        data.user.email.split('@')[0] ??
        'Usuario LiveBid';

      const nuevo = this.usuariosRepo.create({
        idUsuario: userId,
        nombreCompleto: String(nombre),
        correo: data.user.email,
        telefono: metadatos.phone ? String(metadatos.phone) : null,
        estado: 'Activo',
      });
      await this.usuariosRepo.save(nuevo);

      const rol = await this.rolesRepo.findOneBy({ nombreRol: rolElegido });
      if (!rol) {
        throw apiError(
          HttpStatus.INTERNAL_SERVER_ERROR,
          ErrorCodes.ERROR_REGISTRO,
          'Rol no configurado en la base de datos.',
        );
      }
      await this.usuarioRolesRepo.save(
        this.usuarioRolesRepo.create({
          idUsuario: userId,
          idRol: rol.idRol,
        }),
      );
      this.logger.log(
        `Perfil creado para login social (${rolElegido}): ${data.user.email}`,
      );
    } else if (existente.estado !== 'Activo') {
      throw apiError(
        HttpStatus.FORBIDDEN,
        ErrorCodes.CUENTA_BLOQUEADA,
        this.mensajePorEstado(existente.estado),
        {
          estado: existente.estado,
          motivo: existente.motivoEstado,
          fechaEstado: existente.fechaEstado,
        },
      );
    }

    return this.quienSoy(userId);
  }

  async verificarOauth(
    userId: string,
  ): Promise<{
    existe: boolean;
    estado?: string;
    motivo?: string | null;
    fechaEstado?: Date | null;
  }> {
    const existente = await this.usuariosRepo.findOneBy({
      idUsuario: userId,
    });

    if (!existente) {
      return { existe: false };
    }

    if (existente.estado === 'Inactivo') {
      try {
        await this.usuariosService.purgarUsuario(userId);
      } catch (e) {
        this.logger.error(
          'Purga de usuario inactivo falló:',
          e instanceof Error ? e.message : e,
        );
        throw apiError(
          HttpStatus.INTERNAL_SERVER_ERROR,
          'PURGA_FALLIDA',
          'No pudimos eliminar los datos del usuario. Intenta de nuevo.',
        );
      }
      return { existe: false };
    }

    if (
      existente.estado === 'Suspendido' ||
      existente.estado === 'Bloqueado'
    ) {
      return {
        existe: true,
        estado: existente.estado,
        motivo: existente.motivoEstado,
        fechaEstado: existente.fechaEstado,
      };
    }

    return { existe: true };
  }

  async verificarYRestablecer(dto: RecuperarVerificarDto) {
    const usuario = await this.usuariosRepo.findOneBy({
      correo: dto.correo,
    });
    if (!usuario || usuario.estado !== 'Activo') {
      throw apiError(
        HttpStatus.BAD_REQUEST,
        'CODIGO_EXPIRADO',
        'El código expiró o no fue solicitado. Solicita uno nuevo.',
      );
    }

    const hashGuardado = await this.leerCodigoRecuperacion(dto.correo);
    if (!hashGuardado) {
      throw apiError(
        HttpStatus.BAD_REQUEST,
        'CODIGO_EXPIRADO',
        'El código expiró o no fue solicitado. Solicita uno nuevo.',
      );
    }

    const hashRecibido = createHash('sha256')
      .update(dto.codigo)
      .digest('hex');
    if (hashRecibido !== hashGuardado) {
      throw apiError(
        HttpStatus.BAD_REQUEST,
        'CODIGO_INVALIDO',
        'El código no coincide. Revisa el último correo que te enviamos e inténtalo de nuevo.',
      );
    }

    await this.borrarCodigoRecuperacion(dto.correo);

    const { error } = await this.supabase.auth.admin.updateUserById(
      usuario.idUsuario,
      { password: dto.nueva_contrasena },
    );

    if (error) {
      this.logger.error('updateUserById falló:', error.message);
      throw apiError(
        HttpStatus.INTERNAL_SERVER_ERROR,
        'ERROR_REESTABLECER',
        'No pudimos actualizar la contraseña. Intenta de nuevo.',
      );
    }

    return {
      mensaje:
        'Contraseña restablecida. Inicia sesión con tu nueva contraseña.',
    };
  }

  private async guardarCodigoRecuperacion(
    correo: string,
    hash: string,
  ): Promise<void> {
    const clave = `recuperar:${correo}`;
    this.codigosRecuperacion.set(clave, {
      hash,
      expira: Date.now() + TTL_CODIGO_RECUPERACION_S * 1_000,
    });
    try {
      await this.redis?.set(clave, hash, 'EX', TTL_CODIGO_RECUPERACION_S);
    } catch (e) {
      this.logger.warn(
        'Redis no disponible al guardar el código (usando memoria local):',
        e instanceof Error ? e.message : e,
      );
    }
  }

  private async leerCodigoRecuperacion(correo: string): Promise<string | null> {
    const clave = `recuperar:${correo}`;
    try {
      const enRedis = await this.redis?.get(clave);
      if (enRedis) return enRedis;
    } catch (e) {
      this.logger.warn(
        'Redis no disponible al leer el código (usando memoria local):',
        e instanceof Error ? e.message : e,
      );
    }
    const enMemoria = this.codigosRecuperacion.get(clave);
    if (!enMemoria) return null;
    if (enMemoria.expira <= Date.now()) {
      this.codigosRecuperacion.delete(clave);
      return null;
    }
    return enMemoria.hash;
  }

  private async borrarCodigoRecuperacion(correo: string): Promise<void> {
    const clave = `recuperar:${correo}`;
    this.codigosRecuperacion.delete(clave);
    try {
      await this.redis?.del(clave);
    } catch {
      // Sin Redis, la clave expira sola por TTL; no hay nada más que hacer.
    }
  }

  private mensajePorEstado(estado: string): string {
    if (estado === 'Suspendido') {
      return 'Tu cuenta está suspendida.';
    }
    if (estado === 'Bloqueado') {
      return 'Tu cuenta fue baneada.';
    }
    return 'Tu cuenta está eliminada o inactiva.';
  }

  async logout(userId: string, accessToken?: string): Promise<void> {    await this.sesionesRepo.update(
      { idUsuario: userId, activa: true },
      { activa: false },
    );

    if (accessToken) {
      try {
        const { error } = await this.supabase.auth.admin.signOut(
          accessToken,
          'global',
        );
        if (error) {
          this.logger.warn(
            `No se pudo revocar el token en Supabase: ${error.message}`,
          );
        }
      } catch (e) {
        this.logger.warn(
          'Error al revocar token en Supabase:',
          e instanceof Error ? e.message : e,
        );
      }
    }
  }
}
