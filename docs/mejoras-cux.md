# Propuestas adicionales de CUX para Agente Fílmico

Estas ideas complementan los ajustes rápidos ya aplicados y buscan fortalecer la experiencia conversacional y la lectura de contexto del archivo.

## 1) Botones de seguimiento y rutas guiadas
- Renderizar `followUpSuggestions` (cuando el modelo los devuelva) como chips clicables debajo del comentario general.
- Incluir mensajes breves tipo "Si quieres seguir esta ruta, prueba con…" para reforzar la idea de co-narración.
- Permitir que los chips rellenen automáticamente el input de chat para acelerar la exploración.

## 2) Resumen contextual de la playlist
- Mostrar un pequeño resumen lateral con las etiquetas dominantes (lugares, fechas aproximadas, temas) detectadas en los planos recuperados.
- El resumen ayudaría a ubicar la selección dentro del archivo MAFI y a distinguir contexto del archivo vs. contexto general que aporta el modelo.

## 3) Estados de error más pedagógicos
- Cuando falle la conexión al RAG o al AI Gateway, mostrar un bloque que explique brevemente el paso afectado (ej. "La búsqueda en el archivo no respondió a tiempo").
- Sugerir acciones concretas: reintentar, simplificar la consigna o pedir temas vecinos.

## 4) Panel de accesibilidad narrativa
- Agregar un modo opcional que aumente el contraste de las etiquetas de razón y los subtítulos, pensando en lectores en ambientes luminosos.
- Permitir cambiar el tamaño del texto de la playlist sin alterar el layout general.

## 5) Referencias a las fuentes
- En cada plano, destacar visualmente si la evidencia proviene directamente del archivo (texto recuperado) o si es una inferencia generada por el modelo.
- Podría mostrarse como una etiqueta "Del archivo" vs. "Interpretación del agente" para cuidar la transparencia.
