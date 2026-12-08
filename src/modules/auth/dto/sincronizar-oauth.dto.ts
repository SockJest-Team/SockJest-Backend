import { IsIn, IsOptional, IsString } from 'class-validator';

export class SincronizarOauthDto {
  @IsOptional()
  @IsString()
  @IsIn(['Comprador', 'Subastador', 'Usuario'])
  rol?: string;
}
