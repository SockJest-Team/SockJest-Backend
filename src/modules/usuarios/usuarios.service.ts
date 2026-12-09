import {
  ConflictException,
  Injectable,
  NotFoundException,
  HttpStatus,
} from '@nestjs/common';
import { UpdateUsuarioDto } from './dto/update-usuario.dto';
import { EstadoUsuarioDto } from './dto/estado-usuario.dto';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { Usuarios } from '../../entities/Usuarios';
import { DataSource, Repository } from 'typeorm';
import { Roles } from '../../entities/Roles';
import { UsuarioRoles } from '../../entities/UsuarioRoles';
import { ChangeRoleDto } from './dto/change-role.dto';
import { apiError } from '../../common/utils/api-error';
import { ErrorCodes } from '../../common/constants/error-codes';

@Injectable()
export class UsuariosService {
  constructor(
    @InjectRepository(Usuarios)
    private readonly usuariosRepo: Repository<Usuarios>,
    @InjectRepository(UsuarioRoles)
    private readonly usuariosRolesRepo: Repository<UsuarioRoles>,
    @InjectRepository(Roles) private readonly rolesRepo: Repository<Roles>,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {}

  findAll() {
    return this.usuariosRepo.find();
  }

  async findOne(idUsuario: string) {
    const usuario = await this.usuariosRepo.findOneBy({ idUsuario });
    if (!usuario) {
      throw new NotFoundException('Usuario no encontrado');
    }
    return usuario;
  }

  async update(idUsuario: string, dto: UpdateUsuarioDto) {
    await this.findOne(idUsuario);
    await this.usuariosRepo.update({ idUsuario }, dto);
    return this.findOne(idUsuario);
  }

  async changeRole(idUsuario: string, dto: ChangeRoleDto) {
    await this.findOne(idUsuario);

    const rol = await this.rolesRepo.findOneBy({ nombreRol: dto.rol });
    if (!rol) {
      throw new NotFoundException('Rol no configurado en la base de datos');
    }

    const yaLoTiene = await this.usuariosRolesRepo.findOneBy({
      idUsuario,
      idRol: rol.idRol,
    });
    if (yaLoTiene) {
      throw new ConflictException('El usuario ya tiene ese rol asignado');
    }

    const nuevaAsignación = this.usuariosRolesRepo.create({
      idUsuario,
      idRol: rol.idRol,
    });
    return this.usuariosRolesRepo.save(nuevaAsignación);
  }

  async getRoles(idUsuario: string) {
    const registros = await this.usuariosRolesRepo.find({
      where: { idUsuario },
      relations: ['idRol2'],
    });
    return registros.map((r) => r.idRol2.nombreRol);
  }

  async remove(idUsuario: string) {
    await this.findOne(idUsuario);
    return this.usuariosRepo.update({ idUsuario }, { estado: 'Inactivo' });
  }

  async actualizarEstado(
    idAdmin: string,
    idUsuario: string,
    dto: EstadoUsuarioDto,
  ) {
    if (idAdmin === idUsuario) {
      throw apiError(
        HttpStatus.BAD_REQUEST,
        'ESTADO_PROPIO',
        'No puedes cambiar tu propio estado.',
      );
    }

    const usuario = await this.usuariosRepo.findOneBy({ idUsuario });
    if (!usuario) {
      throw apiError(
        HttpStatus.NOT_FOUND,
        ErrorCodes.USUARIO_NO_ENCONTRADO,
        'Usuario no encontrado.',
      );
    }

    if (dto.estado !== 'Activo' && !dto.motivo) {
      throw apiError(
        HttpStatus.BAD_REQUEST,
        'MOTIVO_REQUERIDO',
        'Debes indicar el motivo.',
      );
    }

    await this.usuariosRepo.update(
      { idUsuario },
      {
        estado: dto.estado,
        motivoEstado: dto.estado === 'Activo' ? null : dto.motivo,
        fechaEstado: dto.estado === 'Activo' ? null : new Date(),
      },
    );

    const actualizado = await this.usuariosRepo.findOneBy({ idUsuario });
    if (!actualizado) {
      throw apiError(
        HttpStatus.NOT_FOUND,
        ErrorCodes.USUARIO_NO_ENCONTRADO,
        'Usuario no encontrado.',
      );
    }

    return {
      idUsuario: actualizado.idUsuario,
      estado: actualizado.estado,
      motivo: actualizado.motivoEstado,
      fechaEstado: actualizado.fechaEstado,
    };
  }

  async purgarUsuario(idUsuario: string): Promise<void> {
    await this.dataSource.transaction(async (em) => {
      await em.query(
        'UPDATE subastas SET id_ganador = NULL WHERE id_ganador = $1',
        [idUsuario],
      );
      await em.query(
        'UPDATE subastas SET id_admin_aprobador = NULL WHERE id_admin_aprobador = $1',
        [idUsuario],
      );
      await em.query(
        'DELETE FROM pujas WHERE id_usuario = $1 OR id_subasta IN (SELECT id_subasta FROM subastas WHERE id_subastador = $1)',
        [idUsuario],
      );
      await em.query(
        'DELETE FROM envios_pedidos WHERE id_comprador = $1 OR id_subasta IN (SELECT id_subasta FROM subastas WHERE id_subastador = $1)',
        [idUsuario],
      );
      await em.query(
        'DELETE FROM pagos WHERE id_comprador = $1 OR id_subasta IN (SELECT id_subasta FROM subastas WHERE id_subastador = $1)',
        [idUsuario],
      );
      await em.query(
        'DELETE FROM calificaciones WHERE id_comprador = $1 OR id_subastador = $1',
        [idUsuario],
      );
      await em.query(
        'DELETE FROM subasta_historial_estados WHERE id_usuario_responsable = $1 OR id_subasta IN (SELECT id_subasta FROM subastas WHERE id_subastador = $1)',
        [idUsuario],
      );
      await em.query(
        'DELETE FROM reservas_acceso WHERE id_comprador = $1 OR id_subasta IN (SELECT id_subasta FROM subastas WHERE id_subastador = $1)',
        [idUsuario],
      );
      await em.query(
        'DELETE FROM reportes_subasta WHERE id_reportador = $1 OR id_subasta IN (SELECT id_subasta FROM subastas WHERE id_subastador = $1)',
        [idUsuario],
      );
      await em.query(
        'DELETE FROM subasta_imagenes WHERE id_subasta IN (SELECT id_subasta FROM subastas WHERE id_subastador = $1)',
        [idUsuario],
      );
      await em.query(
        'DELETE FROM subasta_zonas_envio WHERE id_subasta IN (SELECT id_subasta FROM subastas WHERE id_subastador = $1)',
        [idUsuario],
      );
      await em.query(
        'DELETE FROM notificaciones WHERE id_usuario = $1 OR id_subasta IN (SELECT id_subasta FROM subastas WHERE id_subastador = $1)',
        [idUsuario],
      );
      await em.query('DELETE FROM sesiones WHERE id_usuario = $1', [
        idUsuario,
      ]);
      await em.query('DELETE FROM apelaciones WHERE id_usuario = $1', [
        idUsuario,
      ]);
      await em.query('DELETE FROM subastas WHERE id_subastador = $1', [
        idUsuario,
      ]);
      await em.query('DELETE FROM usuario_roles WHERE id_usuario = $1', [
        idUsuario,
      ]);
      await em.query('DELETE FROM usuarios WHERE id_usuario = $1', [
        idUsuario,
      ]);
    });
  }
}
