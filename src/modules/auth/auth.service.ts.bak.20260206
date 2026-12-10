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

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    @Inject('SUPABASE_CLIENT') private readonly supabase: SupabaseClient,
    private readonly config: ConfigService,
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

      const { data, error } = await this.supabase.auth.admin.generateLink({
        type: 'recovery',
        email: correo,
      });

      if (error || !data?.properties?.email_otp) {

        this.logger.error(
          'generateLink(recovery) falló:',
          error?.message ?? 'sin OTP',
        );
        return respuestaGenerica;
      }

      await this.emailService.correoCodigoRecuperacion(
        { email: usuario.correo, nombre: usuario.nombreCompleto },
        { codigo: data.properties.email_otp },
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
        HttpStatus.FORBIDDEN,
        ErrorCodes.CUENTA_BLOQUEADA,
        'Tu cuenta no puede restablecer la contraseña.',
      );
    }

    const url = `${this.config.getOrThrow<string>('SUPABASE_URL')}/auth/v1/verify`;
    const apiKey = this.config.getOrThrow<string>(
      'SUPABASE_SERVICE_ROLE_KEY',
    );

    const respuesta = await fetch(url, {
      method: 'POST',
      headers: {
        apikey: apiKey,
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        email: dto.correo,
        token: dto.codigo,
        type: 'recovery',
      }),
    });

    const cuerpo = (await respuesta.json().catch(() => null)) as {
      user?: { id?: string };
      access_token?: string;
      error_code?: string;
      error_description?: string;
      msg?: string;
    } | null;

    if (!respuesta.ok) {
      const descripcion = `${cuerpo?.error_code ?? ''} ${
        cuerpo?.error_description ?? ''
      } ${cuerpo?.msg ?? ''}`;
      if (
        cuerpo?.error_code === 'otp_expired' ||
        descripcion.includes('expired')
      ) {
        throw apiError(
          HttpStatus.BAD_REQUEST,
          'CODIGO_EXPIRADO',
          'El código expiró. Pide uno nuevo.',
        );
      }
      throw apiError(
        HttpStatus.BAD_REQUEST,
        'CODIGO_INVALIDO',
        'Código incorrecto. Revísalo e intenta de nuevo.',
      );
    }

    const idAuth = cuerpo?.user?.id;
    if (!idAuth) {
      throw apiError(
        HttpStatus.BAD_REQUEST,
        'CODIGO_INVALIDO',
        'Código incorrecto. Revísalo e intenta de nuevo.',
      );
    }

    const { error } = await this.supabase.auth.admin.updateUserById(idAuth, {
      password: dto.nueva_contrasena,
    });

    if (error) {
      this.logger.error('updateUserById falló:', error.message);
      throw apiError(
        HttpStatus.INTERNAL_SERVER_ERROR,
        'ERROR_REESTABLECER',
        'No pudimos actualizar la contraseña. Intenta de nuevo.',
      );
    }

    if (cuerpo?.access_token) {
      try {
        await this.supabase.auth.admin.signOut(cuerpo.access_token);
      } catch (e) {
        this.logger.warn(
          'No se pudo cerrar la sesión de recuperación:',
          e instanceof Error ? e.message : e,
        );
      }
    }

    return {
      mensaje:
        'Contraseña restablecida. Inicia sesión con tu nueva contraseña.',
    };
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
