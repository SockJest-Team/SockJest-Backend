import {
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Length,
} from 'class-validator';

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

  @IsOptional()
  @IsUUID()
  readonly idCompradorEsperado?: string;
}
