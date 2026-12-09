import {
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

export class ResolverApelacionDto {
  @IsIn(['Aprobada', 'Rechazada'])
  estado!: 'Aprobada' | 'Rechazada';

  @IsOptional()
  @IsString()
  @MinLength(10)
  @MaxLength(1000)
  respuesta?: string;
}
