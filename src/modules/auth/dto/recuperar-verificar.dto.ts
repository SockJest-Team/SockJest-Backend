import { IsEmail, IsString, Length, MaxLength, MinLength } from 'class-validator';

export class RecuperarVerificarDto {
  @IsEmail()
  correo!: string;

  @IsString()
  @Length(6, 6)
  codigo!: string;

  @IsString()
  @MinLength(6)
  @MaxLength(100)
  nueva_contrasena!: string;
}
