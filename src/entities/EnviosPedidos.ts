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
import { Usuarios } from './Usuarios';

/**
 * Dirección de entrega definida por el GANADOR de una subasta.
 *
 * Es única por subasta y el backend valida que respete el alcance de envío
 * elegido por el subastador al publicar:
 *  - Internacional    → cualquier país.
 *  - NacionalTodo     → el país debe coincidir con `subastas.pais_envio`.
 *  - NacionalRegiones → además, la región (o el municipio) debe estar en la
 *    lista de zonas permitidas de la subasta.
 */
@Index('envios_pedidos_pkey', ['idEnvio'], { unique: true })
@Index('envios_pedidos_id_subasta_key', ['idSubasta'], { unique: true })
@Index('idx_envios_comprador', ['idComprador'], {})
@Entity('envios_pedidos', { schema: 'public' })
export class EnviosPedidos {
  @PrimaryGeneratedColumn({ type: 'bigint', name: 'id_envio' })
  idEnvio: string;

  @Column('bigint', { name: 'id_subasta', unique: true })
  idSubasta: string;

  @Column('uuid', { name: 'id_comprador' })
  idComprador: string;

  @Column('character varying', { name: 'pais', length: 100 })
  pais: string;

  @Column('character varying', { name: 'region_codigo', length: 20 })
  regionCodigo: string;

  @Column('character varying', { name: 'region_nombre', length: 150 })
  regionNombre: string;

  @Column('character varying', { name: 'ciudad', length: 150 })
  ciudad: string;

  @Column('character varying', { name: 'direccion', length: 300 })
  direccion: string;

  @Column('character varying', {
    name: 'estado',
    length: 20,
    default: () => "'Definido'",
  })
  estado: string;

  @Column('timestamp with time zone', {
    name: 'fecha_definicion',
    default: () => 'now()',
  })
  fechaDefinicion: Date;

  @ManyToOne(() => Subastas)
  @JoinColumn([{ name: 'id_subasta', referencedColumnName: 'idSubasta' }])
  idSubasta2: Relation<Subastas>;

  @ManyToOne(() => Usuarios)
  @JoinColumn([{ name: 'id_comprador', referencedColumnName: 'idUsuario' }])
  idComprador2: Relation<Usuarios>;
}
