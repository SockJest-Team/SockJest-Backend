import {
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Length,
} from 'class-validator';

/**
 * Dirección de entrega definida por el ganador de una subasta.
 *
 * El backend valida que respete el alcance de la subasta:
 *  - Internacional    → cualquier país.
 *  - NacionalTodo     → el país debe ser el país de alcance.
 *  - NacionalRegiones → además, la región o el municipio debe estar entre
 *    las zonas permitidas por el subastador.
 */
export class CrearEnvioDto {
  @IsString()
  @IsNotEmpty()
  @Length(2, 100)
  readonly pais!: string;

  @IsString()
  @IsNotEmpty()
  @Length(1, 20)
  readonly regionCodigo!: string;

  @IsString()
  @IsNotEmpty()
  @Length(1, 150)
  readonly regionNombre!: string;

  @IsString()
  @IsNotEmpty()
  @Length(1, 150)
  readonly ciudad!: string;

  @IsString()
  @IsNotEmpty()
  @Length(10, 300)
  readonly direccion!: string;

  /** Por si el frontend quiere atar el envío al usuario autenticado. */
  @IsOptional()
  @IsUUID()
  readonly idCompradorEsperado?: string;
}
