import {
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

export class EstadoUsuarioDto {
  @IsIn(['Activo', 'Suspendido', 'Bloqueado'])
  estado!: string;

  @IsOptional()
  @IsString()
  @MinLength(10)
  @MaxLength(500)
  motivo?: string;
}
