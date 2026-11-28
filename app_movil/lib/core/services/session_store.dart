import 'package:flutter_secure_storage/flutter_secure_storage.dart';

/// Guarda los datos de acceso en el almacenamiento seguro del dispositivo.
class SessionStore {
  static const _storage = FlutterSecureStorage();
  static const _tokenKey = 'session_token';
  static const _tutorIdKey = 'tutor_id';

  /// Conserva el token y el identificador del tutor para solicitudes posteriores.
  Future<void> save({required String token, required int tutorId}) async {
    await _storage.write(key: _tokenKey, value: token);
    await _storage.write(key: _tutorIdKey, value: tutorId.toString());
  }

  /// Lee el token disponible en este dispositivo.
  Future<String?> get token => _storage.read(key: _tokenKey);

  /// Recupera el identificador del tutor si se guardó como entero.
  Future<int?> get tutorId async =>
      int.tryParse((await _storage.read(key: _tutorIdKey)) ?? '');

  /// Elimina los datos de la sesión guardada.
  Future<void> clear() async {
    await _storage.delete(key: _tokenKey);
    await _storage.delete(key: _tutorIdKey);
  }
}
