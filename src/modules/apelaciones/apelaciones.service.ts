import {
  Injectable,
  NotFoundException,
  HttpStatus,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Apelaciones } from '../../entities/Apelaciones';
import { Usuarios } from '../../entities/Usuarios';
import { apiError } from '../../common/utils/api-error';

@Injectable()
export class ApelacionesService {
  constructor(
    @InjectRepository(Apelaciones)
    private readonly apelacionesRepo: Repository<Apelaciones>,
    @InjectRepository(Usuarios)
    private readonly usuariosRepo: Repository<Usuarios>,
  ) {}

  async crear(idUsuario: string, motivo: string) {
    const pendiente = await this.apelacionesRepo.findOneBy({
      idUsuario,
      estado: 'Pendiente',
    });
    if (pendiente) {
      throw apiError(
        HttpStatus.CONFLICT,
        'APELACION_DUPLICADA',
        'Ya tienes una apelación en revisión.',
      );
    }
    const apelacion = this.apelacionesRepo.create({ idUsuario, motivo });
    return this.apelacionesRepo.save(apelacion);
  }

  async crearSinAuth(correo: string, motivo: string) {
    const usuario = await this.usuariosRepo.findOneBy({ correo });
    if (!usuario || !['Suspendido', 'Bloqueado'].includes(usuario.estado)) {
      throw apiError(
        HttpStatus.NOT_FOUND,
        'APELACION_SIN_CUENTA',
        'No encontramos una cuenta suspendida o baneada con ese correo.',
      );
    }
    const pendiente = await this.apelacionesRepo.findOneBy({
      idUsuario: usuario.idUsuario,
      estado: 'Pendiente',
    });
    if (pendiente) {
      throw apiError(
        HttpStatus.CONFLICT,
        'APELACION_DUPLICADA',
        'Ya tienes una apelación en revisión.',
      );
    }
    const apelacion = this.apelacionesRepo.create({
      idUsuario: usuario.idUsuario,
      motivo,
    });
    return this.apelacionesRepo.save(apelacion);
  }

  async findAll() {
    return this.apelacionesRepo.find({
      where: { estado: 'Pendiente' },
      relations: ['idUsuario2'],
      order: { fechaCreacion: 'DESC' },
    });
  }

  async resolver(
    idApelacion: string,
    estado: 'Aprobada' | 'Rechazada',
    respuesta?: string,
  ) {
    const apelacion = await this.apelacionesRepo.findOneBy({ idApelacion });
    if (!apelacion) throw new NotFoundException('Apelación no encontrada');

    apelacion.estado = estado;
    apelacion.respuesta = respuesta ?? null;
    apelacion.fechaResolucion = new Date();
    await this.apelacionesRepo.save(apelacion);

    if (estado === 'Aprobada') {
      await this.usuariosRepo.update(apelacion.idUsuario, {
        estado: 'Activo',
        motivoEstado: null,
        fechaEstado: null,
      });
    }

    return { ok: true };
  }
}
