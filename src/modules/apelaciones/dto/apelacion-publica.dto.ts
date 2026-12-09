import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';

export class ApelacionPublicaDto {
  @IsEmail()
  correo!: string;

  @IsString()
  @MinLength(10)
  @MaxLength(500)
  motivo!: string;
}
