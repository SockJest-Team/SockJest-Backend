import { IsEmail } from 'class-validator';

export class RecuperarContrasenaDto {
  @IsEmail()
  correo!: string;
}
