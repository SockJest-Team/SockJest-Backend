import { IsEmail } from 'class-validator';

/** Paso 1 de la recuperación: pedir el código OTP al correo. */
export class RecuperarContrasenaDto {
  @IsEmail()
  correo!: string;
}
