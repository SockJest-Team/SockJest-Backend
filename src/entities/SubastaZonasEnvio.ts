import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Relation,
} from 'typeorm';
import { Subastas } from './Subastas';

/**
 * Zona de envío específica de una subasta (solo cuando
 * `subastas.alcance_envio = 'NacionalRegiones'`).
 *
 * - tipo 'Region'  → un departamento/estado/provincia entero.
 * - tipo 'Ciudad'  → un municipio concreto (codigo = "REGION:Ciudad").
 *
 * Las coordenadas se guardan para que el mapa del formulario pueda dibujar
 * los pins sin volver a consultar el dataset de ubicaciones.
 */
@Index('idx_zonas_envio_subasta', ['idSubasta'], {})
@Index('subasta_zonas_envio_pkey', ['idZona'], { unique: true })
@Entity('subasta_zonas_envio', { schema: 'public' })
export class SubastaZonasEnvio {
  @PrimaryGeneratedColumn({ type: 'bigint', name: 'id_zona' })
  idZona: string;

  @Column('bigint', { name: 'id_subasta' })
  idSubasta: string;

  @Column('character varying', { name: 'tipo', length: 10 })
  tipo: 'Region' | 'Ciudad';

  @Column('character varying', { name: 'codigo', length: 30 })
  codigo: string;

  @Column('character varying', { name: 'nombre', length: 160 })
  nombre: string;

  @Column('double precision', { name: 'lat', nullable: true })
  lat: number | null;

  @Column('double precision', { name: 'lng', nullable: true })
  lng: number | null;

  @Column('timestamp with time zone', {
    name: 'created_at',
    default: () => 'now()',
  })
  createdAt: Date;

  @ManyToOne(() => Subastas, (subastas) => subastas.zonasEnvio)
  @JoinColumn([{ name: 'id_subasta', referencedColumnName: 'idSubasta' }])
  idSubasta2: Relation<Subastas>;
}
