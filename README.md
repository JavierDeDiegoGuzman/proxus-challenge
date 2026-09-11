# PROXUS — De un generador de quizzes a un espacio de estudio

Una evolución del tutor inicial para estudiar PDFs mediante cuatro fases: **Comprende, Reconstruye, Explica y Repasa**. Añadí práctica adaptativa, preguntas dudosas, examen final, explicación por voz y un cierre que ayuda a recuperar el hilo en la siguiente visita.

Es un MVP local para el challenge, no una aplicación multiusuario lista para producción. He priorizado el núcleo educativo, la experiencia y las decisiones que puedo explicar.

## Qué problema elegí

Cuando empecé el challenge me encontré con una aplicación que tenía una experiencia de estudio bastante limitada. La interacción principal estaba muy centrada en hacer quizzes y, además, había algunos problemas de lógica que afectaban bastante a la experiencia. Por ejemplo, al responder correctamente solo una pregunta de un quiz de dos, podía mostrarse un resultado de 1/1, aunque faltase la otra respuesta. Esa nota no reflejaba el ejercicio completo y podía dar una impresión engañosa del resultado.

A partir de ahí, una de mis primeras decisiones fue no limitarme a añadir funcionalidades encima de lo que ya había, sino replantear cómo quería que fuese el proceso de estudio.

Mi objetivo era que el alumno no se limitase a leer contenido o responder preguntas, sino que tuviese que interactuar constantemente con lo que estaba aprendiendo.

Por eso dividí el aprendizaje de cada tema en cuatro fases.

## Instalación y arranque

Necesitas **Node.js, pnpm 10.23.0, Poppler y una clave de Gemini con cuota disponible**. Comprueba que `pdfinfo -v` y `pdftoppm -v` funcionan en tu terminal. No hace falta configurar una base de datos.

Desde la raíz del repositorio:

```powershell
pnpm install
# Solo si todavía no tienes .env:
Copy-Item .env.example .env
```

En macOS/Linux, utiliza `cp .env.example .env` para copiar la plantilla. Añade tu clave en `GOOGLE_GENERATIVE_AI_API_KEY` y configura `GEMINI_MODEL` con un modelo disponible en tu cuenta. Después arranca la aplicación:

```powershell
pnpm run dev
```

Abre [http://localhost:5173](http://localhost:5173). Mantén la terminal abierta y usa `Ctrl+C` para detener la aplicación. Si editas código del backend, reinícialo para cargar los cambios.

## Cómo probarlo manualmente

Una forma sencilla de recorrer el flujo principal es:

1. Sube un PDF con contenido suficiente para generar un tema.
2. Entra en el tema generado, prepara la actividad con su control de generación y prueba **Comprende**:
   - lee uno de los bloques;
   - responde la pregunta de comprensión;
   - comprueba que puedes avanzar al siguiente bloque.
3. En **Reconstruye**:
   - estudia un bloque;
   - ocúltalo e intenta reconstruirlo con tus propias palabras;
   - comprueba que recibes feedback sobre los conceptos recordados y los que faltan.
4. En **Explica · Sócrates**:
   - explica una parte del temario al agente;
   - responde a sus preguntas;
   - comprueba que guía la conversación sin dar directamente todas las respuestas;
   - si quieres probar voz, graba, detén, revisa la transcripción en el editor y envíala;
   - finaliza la explicación y revisa el informe generado.
5. En **Repasa**:
   - realiza un test;
   - marca alguna respuesta como dudosa;
   - comprueba el resultado final y la comparación teniendo en cuenta las dudosas;
   - prueba también una pregunta abierta y revisa su puntuación y feedback.
6. Ten al menos dos documentos con sus bancos test preparados en Repasa y crea un **examen final** para comprobar que mezcla preguntas de distintos temas.
7. Activa el **modo concentración** y comprueba que la interfaz reduce los elementos secundarios sin perder las acciones necesarias.
8. Usa **Terminar por hoy**:
   - deja una nota para la siguiente sesión;
   - termina la sesión;
   - revisa el resumen;
   - vuelve en una nueva visita (por ejemplo, cierra la pestaña y abre la aplicación en otra nueva) y comprueba que aparece la nota. Una recarga de la misma pestaña puede conservar el estado de recordatorio ya presentado.
9. Recarga una actividad en curso para comprobar la recuperación del estado guardado.

## Decisiones de producto y diseño

### Fase 1: Comprende

No quería generar un resumen enorme y genérico de todo el PDF. Preferí dividir el contenido en bloques más pequeños, asociados a determinadas páginas del documento.

La idea es que el alumno vaya estudiando poco a poco. Lee un bloque resumido y, justo después, tiene que responder una pregunta sencilla relacionada con lo que acaba de leer.

La pregunta no está pensada como un examen, sino como una pequeña comprobación de comprensión. Quería introducir aprendizaje activo desde la primera fase y evitar que el alumno pudiera pasar varios minutos simplemente leyendo de forma pasiva.

De esta forma el flujo es más parecido a:

`leer → pensar → comprobar → continuar`

en lugar de simplemente:

`leer → leer → leer`.

### Fase 2: Reconstruye

En la segunda fase reutilizo esos mismos bloques, pero cambio completamente lo que tiene que hacer el alumno.

Después de estudiar un bloque, tiene que intentar explicarlo con sus propias palabras y sin mirar el contenido.

La idea venía de una técnica que conocía: leer un fragmento, apartarlo e intentar escribir lo recordado. Quería que el alumno recuperase la información de memoria. Leer algo varias veces puede dar la sensación de que lo entiendes porque lo reconoces cuando lo ves, pero otra cosa distinta es ser capaz de reconstruirlo sin tenerlo delante.

Después de cada respuesta, el sistema le da feedback indicando qué partes ha recordado correctamente y qué conceptos importantes le han podido faltar.

No quería que este feedback fuese simplemente una nota. Lo importante es que ayude al alumno a detectar qué parte de lo que acaba de estudiar todavía no tiene realmente interiorizada.

### Fase 3: Explica con Sócrates

Para la tercera fase quería ir un paso más allá y hacer que el alumno explicase el contenido de una manera más libre.

Partía de la idea de que explicar algo ayuda a ordenar lo que sabes y a detectar lo que no sabes explicar. Al investigar encontré en la mayéutica socrática una inspiración que encajaba con esa interacción.

Aquí introduje a **Sócrates**, un agente cuyo comportamiento está inspirado en esa forma de aprender mediante preguntas.

La idea es que el agente no actúe como un solucionador que da inmediatamente la respuesta correcta. En su lugar, escucha la explicación del alumno, detecta posibles lagunas y utiliza preguntas, repreguntas y pequeñas pistas para hacerle profundizar.

Lo que busco es que sea el propio alumno quien llegue a una explicación mejor.

Por eso también elegí el nombre de Sócrates: no es únicamente una cuestión estética, sino que describe bastante bien el comportamiento que quería darle al agente.

Una vez termina la explicación, el alumno recibe un informe con feedback sobre cómo ha explicado el tema, qué comprensión ha demostrado en esa conversación y qué conceptos debería reforzar.

### Fase 4: Repasa

La última fase se centra en practicar y comprobar lo aprendido. Puede utilizarse después de las anteriores o directamente cuando el alumno quiera repasar; no tiene que repetir todo el recorrido cada vez.

Implementé tanto preguntas tipo test como preguntas abiertas.

Mi experiencia con Anki influyó en esta fase: me interesaba volver sobre lo que cuesta recordar, pero quería que el alumno pudiera continuar estudiando cuando quisiera. Por eso organicé el repaso en tandas, con mayor presencia de preguntas falladas y sin un límite diario obligatorio.

La preparación busca cubrir conceptos académicos relevantes, no generar siempre tres o diez preguntas por defecto. Durante el desarrollo exploré FSRS, pero el recorrido actual utiliza refuerzo adaptativo por tandas, no un calendario que obligue a esperar fechas. No son lo mismo: repetir dentro de una sesión no equivale a validar retención a largo plazo.

En las preguntas tipo test añadí la posibilidad de marcar una respuesta como **dudosa**.

Me parecía interesante porque en muchos exámenes reales las respuestas incorrectas penalizan y, por tanto, no solo importa saber cuántas preguntas aciertas, sino también decidir cuándo merece la pena arriesgar.

Al terminar, el alumno puede ver su resultado teniendo en cuenta todas sus respuestas y también qué habría ocurrido con las preguntas que había marcado como dudosas.

En las preguntas abiertas preferí no limitarme a decir correcto o incorrecto. El sistema evalúa la respuesta, le asigna una puntuación de 1 a 10 y explica qué partes estaban bien y qué le habría faltado para dar una respuesta mejor.

---

### Una progresión de aprendizaje, no cuatro funcionalidades aisladas

La idea de dividir el estudio en estas cuatro fases no fue simplemente añadir más funcionalidades.

Intenté que hubiese una progresión clara en la forma en la que el alumno interactúa con el contenido:

`comprender → recordar → explicar → repasar`

Primero entiende el contenido con ayuda, después intenta recuperarlo sin mirar, luego tiene que explicarlo de forma más profunda y finalmente comprueba hasta qué punto sería capaz de responder en una evaluación.

Quería que cada fase exigiese algo diferente y que el alumno fuese dependiendo cada vez menos del material original.

---

### Dar contexto a los métodos de estudio

Algunas de estas mecánicas no son las típicas de una plataforma basada únicamente en leer apuntes y hacer tests.

Por eso añadí pequeños iconos de información en las fases en las que pensé que el alumno podía no entender de primeras qué debía hacer o por qué esa actividad podía ayudarle.

La intención no es llenar la interfaz de teoría pedagógica, sino dar el contexto mínimo necesario para que la mecánica tenga sentido.

Por ejemplo, en la fase Sócrates se explica brevemente que el nombre viene de la mayéutica socrática: el tutor no busca dar directamente la respuesta correcta, sino utilizar preguntas y pequeñas pistas para que el propio alumno detecte lagunas y construya una explicación mejor.

Me parecía importante porque, si introduzco una forma de estudiar algo menos habitual, también tengo que ayudar al usuario a entender por qué existe y qué se espera de él.

---

### Temas y examen final

Decidí tratar cada documento que sube el usuario como un tema independiente.

Esto permite que todo el flujo anterior tenga una unidad bastante clara: el alumno sube un PDF, se genera un tema y ese tema pasa por las cuatro fases de aprendizaje.

Pero tampoco quería que el estudio terminase ahí.

Una vez el alumno tiene varios temas, puede generar un **examen final** que mezcla preguntas de todos ellos.

La intención es acercarlo un poco más a una situación real de examen. En un examen normalmente no te preguntan absolutamente todo lo que has estudiado, sino una selección de conceptos de distintos temas.

Aquí ocurre algo parecido: el sistema selecciona preguntas de diferentes contenidos y obliga al alumno a recuperar información de todo lo que ha trabajado, no únicamente del último PDF que acaba de estudiar.

Además, me parecía una buena forma de permitir un repaso global una vez el alumno ha trabajado todos los temas por separado.

---

### Modo concentración

También añadí un **modo concentración**.

La idea fue bastante sencilla: si quiero que la aplicación sirva para estudiar, la propia interfaz no debería convertirse en una distracción. Lo relacioné con estudiar frente a un escritorio despejado y quise trasladar esa sensación a la pantalla. Lo dejé opcional y reversible porque no todo el mundo necesita el mismo entorno.

Al activarlo elimino o reduzco visualmente todos aquellos elementos que no son necesarios para la tarea que el alumno está realizando en ese momento.

No quería crear una funcionalidad compleja detrás de esto. Es principalmente una decisión de experiencia de usuario: limpiar el entorno y dejar únicamente lo necesario para que el foco esté en el contenido.

Incluso los pocos controles que permanecen visibles se atenúan visualmente mientras no se utilizan, pero siguen siendo accesibles para que el usuario pueda salir del modo concentración o abrir el chat cuando lo necesite.

---

### Terminar por hoy

Otra funcionalidad que añadí fue **Terminar por hoy**.

La idea está inspirada en algo que me llamó bastante la atención de _Deep Work_, de Cal Newport: terminar una sesión de trabajo dejando claro dónde te has quedado y qué deberías hacer cuando vuelvas.

Cuando el alumno termina su sesión puede dejar una pequeña nota para su yo del siguiente día.

Puede apuntar, por ejemplo, que un concepto le ha costado especialmente o que quiere empezar repasando una parte concreta.

Además, al cerrar la sesión la aplicación le muestra un pequeño resumen de lo que lleva hecho durante el día, con un tiempo de estudio activo aproximado.

Quería conseguir dos cosas con esto.

Por una parte, que el alumno pueda ver de un vistazo que realmente ha avanzado. Después de una sesión larga es fácil tener la sensación de que simplemente has estado varias horas delante de una pantalla, mientras que ver las fases y actividades que has completado hace mucho más tangible ese progreso.

Por otra, que volver a estudiar al día siguiente tenga la menor fricción posible.

Si ayer terminé pensando "tengo que reforzar escalabilidad", quiero que cuando vuelva a entrar esa nota aparezca de nuevo y me recuerde inmediatamente dónde debería retomar el trabajo.

---

### Rediseño de la interfaz

La interfaz inicial tampoco me parecía especialmente adecuada para una aplicación en la que alguien va a pasar bastante tiempo estudiando.

Había bastante ruido visual, algunos elementos parecían más propios de un prototipo técnico y la jerarquía de la información no siempre dejaba claro qué tenía que hacer el alumno en cada momento.

No quería hacer un rediseño simplemente por gusto.

Intenté que cada cambio tuviese alguna razón detrás: eliminar información que no ayudaba al alumno, dar más protagonismo a la fase actual, simplificar la navegación, mejorar los estados activos y reducir elementos que distraían.

También rediseñé el chat para que se sintiese como una parte real de la experiencia de estudio y no como una herramienta técnica añadida al lado.

Para llegar al diseño final fui iterando bastante.

Utilicé generación de imágenes con IA para crear distintos prototipos visuales y comparar alternativas de layout, jerarquía, densidad, distribución y color.

No utilicé esas imágenes como diseños que copiar directamente. Las usé como una forma rápida de explorar distintas direcciones, ver qué funcionaba y qué no, e ir refinando la interfaz hasta llegar a algo que encajase con lo que quería construir.

Este proceso me permitió descartar rápidamente algunas ideas que podían parecer buenas de forma aislada pero que, al llevarlas a una pantalla completa, generaban demasiado ruido o no transmitían la sensación que buscaba.

---

### Paleta Calm Focus

También decidí sustituir la paleta original.

Busqué una dirección visual que tuviese sentido para una herramienta de estudio: una interfaz clara, tranquila, con buen contraste y en la que el color sirviese principalmente para comunicar jerarquía y estado, no simplemente para decorar.

No elegí la paleta de una sola vez.

Fui generando diferentes prototipos con IA y probando distintas combinaciones dentro de interfaces completas. Eso me ayudó a ver cómo se comportaban realmente los colores en el producto y no solo como una lista de colores aislados.

De esas iteraciones salió la dirección que terminé llamando **Calm Focus**.

La base utiliza superficies claras y neutras, mientras que el azul funciona como color principal para acciones, selección y foco.

El verde queda reservado para progreso o respuestas correctas, el rojo para errores y el ámbar para estados de atención.

Intenté que los colores tuviesen una semántica consistente.

No quería, por ejemplo, asignar un color diferente a cada fase simplemente para hacer la interfaz más llamativa, porque acabaría generando más ruido del que elimina.

La intención general era crear una interfaz tranquila, con pocas distracciones visuales y cómoda para pasar bastante tiempo leyendo y estudiando.

El objetivo final del rediseño ha sido que la aplicación se sienta más como un **espacio de estudio** que como un dashboard.

---

### Voz en Sócrates: comodidad, control y coste

Quise permitir explicar hablando porque escribir intervenciones largas puede resultar incómodo, especialmente en una tablet. Elegí grabar → transcribir → revisar → enviar, en lugar de una conversación de voz en tiempo real. El alumno conserva el control sobre lo que entrega y la implementación tiene un alcance menor. Hablar no recibe más puntuación que escribir.

La transcripción utiliza Gemini. Se consiguió una transcripción real durante las pruebas, pero también se observaron errores `503 UNAVAILABLE`. Se añadieron reintentos limitados y el texto sigue disponible como alternativa. Pagar no garantiza que desaparezcan los errores de disponibilidad. [Guía del proveedor](https://ai.google.dev/gemini-api/docs/troubleshooting).

Para producción evaluaría un transcriptor especializado como Deepgram Nova-3. No está integrado ni probado en este proyecto. La referencia consultada el 11 de septiembre de 2026 para Nova-3 Multilingual, audio grabado y pago por uso, es **0,0052 USD/minuto**: aproximadamente **0,31 USD/hora** o **5,20 USD por 1.000 intervenciones de un minuto**, sin extras, impuestos, infraestructura ni las llamadas posteriores de Sócrates. [Precios oficiales](https://deepgram.com/pricing).

Con ese coste unitario parece una función razonable para mantener, pero mediría precisión en español y vocabulario académico, latencia y minutos por usuario. Si el uso real no compensase el coste, ajustaría proveedor, duración o alcance y priorizaría el modo escrito. No añadiría voz únicamente por tener otra capacidad de IA.

### Diseñar para escritorio sin olvidar que se estudia también en tablet
La interfaz de escritorio mantiene una navegación lateral fija, pero en tamaños menores de 1024 px esa navegación pasa a ser un panel desplegable. No quería simplemente esconder la sidebar ni comprimir todas las columnas hasta que el texto dejase de leerse.

Los formularios, resultados, tarjetas y botones pasan a una sola columna cuando lo necesitan. Los chats conservan un historial desplazable y un editor accesible; en móvil el chat general se abre como panel completo para no obligar a escribir en una columna estrecha.

También revisé los detalles que suelen romper una pantalla pequeña: `min-width` en contenedores flexibles, títulos largos, botones táctiles, diálogos altos, tablas anchas y alturas que dependían exclusivamente de `100vh`.

La adaptación se comprobó en emulación de móvil y tablet. Eso no sustituye una prueba con teclado virtual, lectores de pantalla o dispositivos físicos, así que lo considero una mejora pendiente antes de afirmar compatibilidad total.

---

### Qué tomé de la investigación y qué sigue siendo una hipótesis

Investigué los métodos para orientar las decisiones, no para presentar esta combinación de pantallas como un método científicamente validado.

- **Recuperación activa:** Roediger y Karpicke estudiaron el efecto de recuperar información frente a volver a estudiarla. Me sirvió para fundamentar Reconstruye y la práctica de Repasa. [Test-Enhanced Learning, 2006](https://www.psychologicalscience.org/journals/psychological-science/j.1467-9280.2006.01693.x/).
- **Autoexplicación:** Chi y colaboradores estudiaron mejoras de comprensión al promover explicaciones del material. Refuerza la dirección de Explica, aunque autoexplicación y diálogo socrático no son actividades idénticas. La mayéutica es una inspiración para la interacción, no una prueba de eficacia del chatbot. [Eliciting Self-Explanations Improves Understanding, 1994](https://www.public.asu.edu/~mtchi/papers/Self-explanations94.pdf).
- **Cierre:** a partir de mi lectura de Deep Work exploré el trabajo de Masicampo y Baumeister sobre planes concretos para objetivos pendientes y su interferencia en otras tareas. Nuestra nota de regreso es una adaptación más sencilla; no garantiza los efectos del estudio ni que cualquier nota equivalga a un plan concreto. [Consider It Done!, 2011](https://users.wfu.edu/masicaej/MasicampoBaumeister2011JPSP.pdf) y [ritual descrito por Cal Newport](https://calnewport.com/drastically-reduce-stress-with-a-work-shutdown-ritual/).

El modo concentración y la paleta responden a decisiones de legibilidad y reducción de elementos secundarios. No he medido que estos colores o que ocultar la sidebar mejoren las notas. Del mismo modo, completar más actividades no demuestra por sí solo aprendizaje duradero.

## Decisiones técnicas

### Una arquitectura pensada para no mezclar interfaz, estudio e IA

Aunque la parte visible del proyecto es una aplicación de estudio, por debajo hay varias decisiones técnicas que intenté mantener separadas.

El proyecto ya estaba organizado como un monorepo con contratos compartidos. Conservé esa base y la amplié para las nuevas actividades. Sus tres piezas principales para el flujo de estudio son: el frontend en React, el servidor en Node con Effect y un paquete compartido con los contratos que utilizan ambos lados.

No quería que el frontend tuviese que adivinar qué datos devuelve cada endpoint ni que el servidor tuviese estructuras distintas para cada pantalla. Por eso los schemas de temas, lectura, práctica, Sócrates, examen y cierre viven en un paquete común.

La idea es sencilla: compartir los contratos permite detectar incompatibilidades entre ambos lados cuando cambia una tanda. La garantía depende de mantener el tipado; la revisión final detectó una exclusión `@ts-nocheck` en el servicio del examen, recogida en las limitaciones. Para una aplicación que tiene bastante estado (preguntas, respuestas, dudas, conversaciones, informes y cierres) me parecía más seguro que dejar contratos implícitos repartidos por el código.

También intenté que los componentes de interfaz se encargasen de presentar el estudio, no de decidir su lógica pedagógica. La selección de preguntas, la corrección, las notas y las reglas de cada fase se resuelven en el servidor. De esta forma una pantalla no puede cambiar una nota solo por cómo interpreta un estado local.

---

### Guardar progreso sin depender de una sesión abierta

Otra decisión importante fue tratar el progreso como algo que debe sobrevivir a recargas, reintentos y cierres de la aplicación.

La persistencia actual es local y basada en archivos. No quería introducir una base de datos solo para el challenge, pero tampoco quería que cada funcionalidad guardase JSON de una forma distinta. Amplié el uso de repositorios para separar almacenamiento y lógica de estudio, con escritura atómica y evolución de los formatos en los recorridos que lo necesitan. La práctica abierta y cerrada comparten almacenamiento; el examen final tiene un estado propio porque reúne varios temas.

En los flujos de práctica y conversación utilicé `requestId` para reconocer reintentos y revisiones para evitar sobrescribir progreso actualizado desde otra pestaña. Estas garantías no son todavía uniformes: en la revisión final se detectó que la creación del examen no deduplica por `requestId`. No presento la persistencia local como una solución distribuida ni todos los endpoints como equivalentes.

Esto es especialmente importante en una aplicación de estudio. Perder una respuesta abierta, duplicar una pregunta o terminar un examen dos veces no es solo un detalle técnico: cambia la experiencia del alumno y puede hacer que deje de confiar en el resultado.

---

### Gemini como parte del flujo, no como una caja negra en el navegador

Las llamadas a Gemini se hacen desde el servidor. El navegador nunca recibe la clave ni decide por su cuenta el prompt de evaluación.

Cuando se trabaja con un PDF, el servidor renderiza únicamente las páginas que necesita y las envía como fuente de contexto. También separa las instrucciones del sistema de los datos del material y pide que el contenido del PDF no se interprete como instrucciones.

No quise asumir que una respuesta del modelo siempre llega perfecta. En los recorridos donde una respuesta parcial puede seguir siendo útil, como Sócrates, se conserva el progreso válido y se continúa con una pregunta neutral. En los recorridos donde no sería correcto inventar datos, como generar una tanda o evaluar una respuesta, el error se muestra sin guardar un resultado incompleto.

También revisé el tiempo de generación de la lectura guiada al detectar que, con PDFs algo largos, podía tardar más de lo que parecía razonable. La lectura primero analiza grupos de páginas para separar contenido académico de portadas, índices o licencias y después genera la síntesis final. Se me ocurrió que esos grupos no dependían unos de otros y podían analizarse en paralelo para ahorrar tiempo.

La implementación deja dos análisis simultáneos como máximo. Así se reduce el tiempo total de espera en documentos largos sin lanzar todas las peticiones a la vez, que habría aumentado el riesgo de cuota, rate limits o errores temporales del proveedor. La síntesis final sigue esperando a tener todos los análisis, por lo que no cambia ni el orden ni la cobertura de la lectura.

No apliqué la misma idea al chat de Sócrates. Cada pregunta depende de la última respuesta del alumno y de la conversación anterior; ejecutar varias llamadas en paralelo no sería una optimización real y podría generar preguntas duplicadas o contradictorias.

También añadí reintentos limitados para errores temporales del proveedor y mensajes distintos para cuota, alta demanda y fallos de formato. La intención no es ocultar que un proveedor externo puede fallar, sino evitar que un error técnico se convierta en pérdida de trabajo o en una explicación confusa para el alumno.

---

### Evaluar sin confundir una puntuación con una verdad absoluta

En las respuestas abiertas la nota no depende solo del número que pueda devolver Gemini. El servidor aplica reglas deterministas sobre la evaluación estructurada: una contradicción central no puede superar un 4 y la ausencia de una idea esencial no puede superar un 6.

Los errores que el flujo identifica como no evaluables no deben convertirse en una penalización para el alumno. La implementación actual también deriva una nota de la categoría si Gemini no proporciona una, y limita la puntuación según omisiones y correcciones; esto es una regla del servidor, no una validación independiente de la precisión semántica. Esto no significa que el modelo no pueda ser útil; significa que preferí no presentar una cifra como objetiva cuando los datos que la sostienen no lo son.

Para las preguntas tipo test, la corrección y la comparación de dudas son totalmente deterministas. La primera respuesta a cada pregunta es la que cuenta para la nota, mientras que los refuerzos posteriores sirven para practicar y no para inflar ni empeorar el resultado.

Además, preparé una pequeña evaluación reproducible del comportamiento de IA. Se ejecuta con:

```bash
pnpm --filter @proxus/server run eval:study-behavior
```

Usa diez casos sintéticos aislados para explorar preguntas socráticas y evaluación abierta ante paráfrasis, omisiones, contradicciones, respuestas irrelevantes e intentos de manipular la nota. En su estado actual construye prompts de evaluación propios; no llama a los servicios reales de esas fases. Por eso la considero una evaluación exploratoria del modelo, no una validación completa del agente del producto. Las reglas automáticas detectan patrones de texto y rangos de nota; no garantizan por sí solas ausencia de soluciones ni pertinencia. El informe guarda modelo, fecha y respuesta obtenida al completar la batería. La primera pasada real quedó interrumpida antes de producir un informe final; no hay una evaluación completa aprobada que presentar. Guardar resultados progresivamente y reutilizar los servicios reales son los siguientes ajustes de este mecanismo. La pertinencia real de una pregunta y la calidad pedagógica quedan señaladas para revisión humana; no quise utilizar otro modelo como juez y convertir esa revisión en una falsa certeza.

---

## Comprobaciones y limitaciones

La parte más importante de esta aplicación no es solo que compile. Cada cambio puede afectar a una respuesta, un intento guardado o una conversación que el alumno ya tenía empezada.

Por eso mantengo pruebas de contratos, persistencia, idempotencia, concurrencia, corrección de práctica, explicaciones, cierre, materiales y transcripción. Los comandos de comprobación disponibles, utilizados durante el desarrollo, son:

```bash
pnpm run format:check
pnpm run typecheck
pnpm --filter @proxus/server run test:typecheck
pnpm test
pnpm --filter @proxus/web run build
```

Las pruebas simuladas comprueban la lógica técnica sin consumir Gemini. Las evaluaciones reales contra Gemini son otra cosa: sirven para observar el comportamiento del modelo, pueden depender de cuota o disponibilidad y no sustituyen una revisión humana de la calidad de las preguntas.

Intenté mantener esa distinción durante todo el proyecto. Que una ruta funcione y que una respuesta sea pedagógicamente buena son dos cosas diferentes, y las dos merecen comprobarse.

### Resultados de la última revisión técnica registrada

Comprobaciones ejecutadas el **11 de septiembre de 2026**. Son los resultados de ese estado del código, no una promesa de que cualquier cambio posterior esté validado.

| Comprobación | Resultado |
|---|---|
| Tests del servidor | 66/66 pasan. |
| Typecheck general | Pasa; el servicio del examen final contiene una exclusión `@ts-nocheck`, por lo que este resultado no cubre su lógica interna. |
| Typecheck de tests | Falla: hay simuladores con contratos desactualizados y valores posiblemente indefinidos. |
| Formato | Pasa. |
| Build web | Pasa; aviso de bundle grande, aproximadamente 933 kB minificados / 283 kB gzip de JavaScript principal. |
| Evaluación real de comportamiento IA | Primera ejecución incompleta; sin informe final aprobado. |

Durante el desarrollo probé personalmente las fases y fui corrigiendo fallos con mis PDFs, incluidos documentos más largos que los ejemplos iniciales de una página. También hubo comprobaciones reales de generación, evaluación abierta y transcripción. Las revisiones visuales y técnicas se hicieron por iteraciones; no equivalen a una prueba exhaustiva de cada combinación de navegador, PDF y proveedor.

### Límites conocidos del estado revisado

- En el examen final quedan por reforzar la deduplicación de creación y el orden de guardado al contestar y marcar dudas rápidamente. Un conflicto puede dejar un mensaje sin recuperación dentro de esa pantalla; no se ha repetido aquí su reproducción visual.
- El tipado del servicio del examen y el typecheck de tests necesitan el cierre indicado arriba. No oculto esos límites detrás del resultado del build.
- La evaluación exploratoria usa prompts propios y guarda su informe al finalizar, por lo que una interrupción puede impedir obtener resultados parciales.
- Cuota y disponibilidad de Gemini condicionan las funciones de IA. Las pruebas simuladas no eliminan esa dependencia.
- El tiempo de estudio es aproximado y la adaptación responsive requiere pruebas en dispositivos físicos.

## Qué haría después con más tiempo

Hay varias cosas que no he priorizado para esta entrega que añadiría.

La primera sería trabajar más el rendimiento general de la aplicación. Hay partes que todavía podrían responder más rápido y, con más tiempo, habría dedicado una fase específica a reducir latencias y hacer que toda la experiencia fuese más fluida.

También habría trabajado la seguridad frente a **prompt injection**. Existen instrucciones para separar el contenido del alumno y del PDF de las reglas del sistema, pero no una defensa validada mediante una evaluación adversarial sistemática. Sería uno de los puntos prioritarios antes de considerar el sistema listo para un entorno real.

En la parte de producto, todavía mejoraría bastante la interfaz y la experiencia de usuario. He priorizado los flujos principales, pero hay muchos detalles pequeños que he dejado sin tocar. Lo mismo ocurre con el diseño responsive: existe una adaptación básica, pero no he podido trabajarla con el mismo nivel de detalle que la versión de escritorio.

También haría más configurable la fase de evaluación. Actualmente, en el tipo test una respuesta incorrecta resta un punto, pero en educación existen muchos sistemas distintos de penalización. Me gustaría que el alumno pudiera elegir el criterio que se utiliza en su examen real y que la aplicación calculase los resultados teniendo en cuenta ese sistema.

Otra mejora que me parece especialmente interesante sería añadir una capa de planificación. No solo decirle al alumno qué estudiar, sino estimar cuántos exámenes debería realizar o cuántas veces tendría que repetir determinadas fases para acercarse al objetivo que se ha marcado.

Por último, seguiría trabajando la fase de Sócrates. Mejoraría tanto la calidad de las preguntas que genera el agente como el informe final. Creo que ahí todavía hay bastante margen para hacer que el agente detecte mejor las lagunas del alumno, adapte las preguntas a lo que está explicando y genere un feedback final más útil y accionable. A nivel visual también le añadiría una foto de perfil a él en el chat, creo que crear personajes así dentro del producto haría que el alumno le tomara más cariño y lo viera más cercano.

En general, con más tiempo habría intentado profundizar más en las partes que ya existen antes que seguir añadiendo funcionalidades nuevas.

## Conclusión

En estos seis días he querido mostrar sobre todo cómo pienso al construir un producto. Mi prioridad ha sido entender qué necesita el alumno y tomar decisiones que le den una razón para utilizar esta aplicación.

He intentado que la complejidad técnica respondiese a una necesidad concreta. Incorporar RAG o ampliar las pruebas tiene sentido cuando ayuda a resolver un problema y a sostener la calidad del sistema. Para este challenge he priorizado construir una experiencia de estudio coherente y explicar las decisiones que hay detrás.

Durante el desarrollo me he hecho una pregunta: ¿qué podría ofrecer esta aplicación para que alguien la eligiese frente a una herramienta como NotebookLM? Mi propuesta está en cómo se conectan las actividades: reconstruir lo aprendido, explicárselo a Sócrates, practicar las dudas y dejar preparado el siguiente día de estudio. Creo que esa combinación puede aportar una razón para elegir el producto, aunque tendría que comprobarlo con usuarios reales, pero he recibido feedback positivo de muchos de mis amigos estudiantes (carreras de letras, ciencias, oposiciones...).

Para mí, el valor está en que el alumno encuentre útil la experiencia. La arquitectura y la complejidad innecesaria me podría hacer ver como alguien muy técnico, pero no era esa mi intención. El siguiente paso sería reforzar esa base, medir qué funciona y mejorar la calidad de lo construido.

Me quedo con haber planteado un producto con una intención clara y decisiones propias. Todavía tiene cosas que pulir, pero esa es la dirección en la que me gustaría seguir trabajando. También quería comentar que he disfrutado mucho durante el proceso, todo este tema del aprendizaje me interesa mucho y me encantaría continuar con ello.
