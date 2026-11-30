/// Reúne la URL base y las rutas consumidas por la aplicación.
class ApiConstants {
  ApiConstants._();

  /// Override for local/network environments:
  /// flutter run --dart-define=API_BASE_URL=http://127.0.0.1:8000
  static const String baseUrl = String.fromEnvironment(
    'API_BASE_URL',
    defaultValue: 'https://ps3-veterinariaasis.onrender.com',
  );

  static const String login = '/api/auth/login';
  static const String patients = '/api/pacientes/';
  static const String triage = '/api/historial/triaje';

  /// Devuelve la ruta de vacunas para el paciente indicado.
  static String vaccinations(int patientId) =>
      '/api/vacunacion/paciente/$patientId';
}