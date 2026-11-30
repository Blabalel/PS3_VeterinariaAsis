import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:http/http.dart' as http;

import '../constants/api_constants.dart';
import 'session_store.dart';

/// Envía solicitudes al backend y traduce cualquier fallo de red o HTTP a mensajes claros.
class ApiClient {
  ApiClient({http.Client? client, SessionStore? sessionStore})
    : _client = client ?? http.Client(),
      _sessionStore = sessionStore ?? SessionStore();

  static const int maxPhotoBytes = 8 * 1024 * 1024; // 8 MiB

  final http.Client _client;
  final SessionStore _sessionStore;

  Uri uri(String path, [Map<String, String>? query]) =>
      Uri.parse('${ApiConstants.baseUrl}$path').replace(queryParameters: query);

  Future<Map<String, String>> headers({bool authenticated = true}) async {
    final result = <String, String>{'Accept': 'application/json'};
    if (authenticated) {
      final token = await _sessionStore.token;
      if (token != null && token.isNotEmpty) {
        result['Authorization'] = 'Bearer $token';
      }
    }
    return result;
  }

  Future<dynamic> get(String path, {Map<String, String>? query}) => _run(
    () async {
      final response = await _client
          .get(uri(path, query), headers: await headers())
          .timeout(const Duration(seconds: 45));
      return _decode(response);
    },
  );

  Future<dynamic> postJson(
    String path,
    Map<String, dynamic> body, {
    bool authenticated = true,
  }) => _run(() async {
    final requestHeaders = await headers(authenticated: authenticated);
    requestHeaders['Content-Type'] = 'application/json';
    final response = await _client
        .post(uri(path), headers: requestHeaders, body: jsonEncode(body))
        .timeout(const Duration(seconds: 45));
    return _decode(response);
  });

  Future<dynamic> postMultipart(
    String path, {
    required Map<String, String> fields,
    required String filePath,
    required String fileField,
  }) => _run(() async {
    final file = File(filePath);
    if (!await file.exists()) {
      throw const ApiException(
        'La fotografía seleccionada ya no está disponible. Elígela nuevamente.',
      );
    }
    final size = await file.length();
    if (size > maxPhotoBytes) {
      throw const ApiException(
        'La fotografía supera el límite de 8 MB. Selecciona una imagen más ligera.',
        statusCode: 413,
      );
    }

    final request = http.MultipartRequest('POST', uri(path));
    request.headers.addAll(await headers());
    request.fields.addAll(fields);
    request.files.add(await http.MultipartFile.fromPath(fileField, filePath));
    final streamed = await _client
        .send(request)
        .timeout(const Duration(seconds: 60));
    return _decode(await http.Response.fromStream(streamed));
  });

  Future<dynamic> _run(Future<dynamic> Function() action) async {
    try {
      return await action();
    } on ApiException {
      rethrow;
    } on SocketException {
      throw const ApiException(
        'Sin conexión a internet. Verifica tus datos móviles o Wi-Fi e intenta nuevamente.',
        isNetworkError: true,
      );
    } on TimeoutException {
      throw const ApiException(
        'El servidor tardó demasiado en responder. Puede estar despertando; intenta de nuevo en unos segundos.',
        isNetworkError: true,
      );
    } on http.ClientException {
      throw const ApiException(
        'Se interrumpió la conexión con el servidor. Intenta nuevamente.',
        isNetworkError: true,
      );
    } on FormatException {
      throw const ApiException(
        'El servidor devolvió una respuesta inesperada. Intenta de nuevo en unos momentos.',
      );
    } catch (_) {
      throw const ApiException(
        'Ocurrió un error inesperado al comunicar con el servidor. Intenta de nuevo.',
      );
    }
  }

  dynamic _decode(http.Response response) {
    dynamic decoded;
    if (response.body.isNotEmpty) {
      try {
        decoded = jsonDecode(response.body);
      } on FormatException {
        decoded = null;
      }
    }

    if (response.statusCode < 200 || response.statusCode >= 300) {
      throw ApiException(
        _extractErrorMessage(response.statusCode, decoded),
        statusCode: response.statusCode,
      );
    }
    return decoded;
  }

  String _extractErrorMessage(int status, dynamic decoded) {
    if (status == 401) {
      return 'Tu sesión expiró o las credenciales son incorrectas. Inicia sesión nuevamente.';
    }
    if (decoded is Map && decoded['detail'] is String) {
      final text = (decoded['detail'] as String).trim();
      if (text.isNotEmpty && !text.contains('<html')) return text;
    }
    return switch (status) {
      400 => 'Revisa los datos ingresados e intenta nuevamente.',
      403 => 'No tienes permisos para realizar esta acción.',
      404 => 'No se encontró el registro solicitado.',
      409 => 'El registro ya existe o fue modificado recientemente.',
      413 => 'La fotografía es demasiado grande (máximo 8 MB).',
      415 => 'El formato de la fotografía no es compatible. Usa JPG o PNG.',
      422 => 'Algunos campos tienen un formato inválido. Revisa el formulario.',
      502 || 503 => 'El servidor está iniciando en la nube. Espera unos segundos e intenta de nuevo.',
      504 => 'El servidor tardó demasiado en responder. Intenta nuevamente.',
      _ => 'Ocurrió un problema en el servidor (código $status). Intenta de nuevo.',
    };
  }
}

/// Representa un error controlado devuelto por el backend o por fallos de red.
class ApiException implements Exception {
  const ApiException(
    this.message, {
    this.statusCode,
    this.isNetworkError = false,
  });

  final String message;
  final int? statusCode;
  final bool isNetworkError;

  @override
  String toString() => message;
}