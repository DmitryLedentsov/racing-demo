NIGHTSHIFT — исправленные модели автомобилей

Историческая записка предыдущего архива. Актуальный каталог из 13 FBX,
аудит текстур и профили физики описаны в CAR-AUDIT-RU.md в корне игры.

В архиве 12 FBX-файлов (11 различных исходных моделей).
Каждая модель содержит ровно 4 отдельных меша колёс:
    wheel_FL — переднее левое
    wheel_FR — переднее правое
    wheel_RL — заднее левое
    wheel_RR — заднее правое

Шины, диски и вращающиеся детали каждого колеса собраны в один меш.
Колёса не объединены с кузовом; оси, неподвижная подвеска и кузов оставлены отдельно.
Ориентация нормализована для Nightshift: Y вверх, перед модели по +Z в Three.js.
FBX Binary 7.4. Материалы, UV-развёртки и связанные текстуры сохранены.
Внешние текстуры находятся рядом с FBX; держите эти файлы вместе.
Одноимённые альтернативные текстуры: использована версия, ближайшая к исходному FBX.
Встроенные текстуры сохранены внутри FBX.
Исправлены ссылки на локальные файлы:
- Toyama: WRX_tex.psd → предоставленный диффузный атлас Toyama_D.png.
- Subaru Impreza: headlights.png / taillight.jpg → предоставленные BaseColor карт фар.
- Subaru WRX STI: Random Normal Map Texture.png → Random_Normal_Map_Texture.png.
- Fulvia: две ссылки .png перенаправлены на одноимённые .jpg из архива.

Некоторые карты отсутствовали в исходном архиве; они не были выдуманы или подменены:
- Fulvia: Fulvia_autres_Metallic.png, Fulvia_autres_Normal.png, Fulvia_autres_Roughness.png,
  Fulvia_chrome_Metallic.png, Fulvia_chrome_Normal.png, Fulvia_chrome_Roughness.png,
  Fulvia_roues_Metallic.png, Fulvia_tech_Metallic.png, Fulvia_tech_Normal.png,
  Fulvia_tech_Roughness.png.
- Subaru WRX STI: Lines (NRML).png (normal map решётки).
Для полного внешнего соответствия можно добавить оригинальные изображения рядом с FBX.

Изменения геометрии:
- Fulvia: разделены оси, убраны служебные демонстрационные плоскости/логотипы.
- Toyama: удалена отдельная демонстрационная плоскость тени.
- Mitsubishi Evo VI: удалены 6 перекрывающихся альтернативных мешей BONNETCAM,
  предназначенных для другого ракурса; основной кузов и капот сохранены.
- GT: исходный ASCII FBX преобразован в Binary, исправлена вертикальная ось.
- У некоторых моделей исправлены вырожденные треугольники и некорректные нормали.
- Lada_2107.fbx и Lada_2107-1.fbx в исходном архиве были идентичны; обе копии сохранены.
Полигональное упрощение (Decimate) не выполнялось.

Проверка:
Все 12 FBX повторно импортированы в Blender 4.3.2 и Three.js.
Применены функции wheelName, modelYaw и нормализация габаритов из проекта Nightshift.
У каждой модели определены 4 колеса, правильные стороны и оси, допустимый радиус.
Обнаруженные Three.js связи материалов и карт сохранены.
Радиус в таблице измерен при приведении автомобиля к длине 4.2 м, как при проверке импортёра.
Пробный запуск имеющегося FBX-оптимизатора на Fulvia с --target 30000 --preset quality
прошёл roundtrip; после оптимизации Three.js также определяет все четыре колеса.
Полноценная визуальная проверка во время гонки на Android не проводилась.

Файл                                                                       Треугольники  Колёса Радиус
2015-volkswagen-polo-r-wrc/FINAL_MODEL_WRC.fbx                                    39,034    4/4    0.343
3d-model-supercar-gt/GT.fbx                                                       33,356    4/4    0.309
Lada_2107.blend-batch/Lada_2107-1.fbx                                             68,411    4/4    0.297
Lada_2107.blend-batch/Lada_2107.fbx                                               68,411    4/4    0.297
fulvia_optimized/Fulvia_02_RENDER_SKETCHFAB.fbx                                   46,920    4/4    0.315
generic-toyama-xr-sedan/Toyama.fbx                                                24,924    4/4    0.313
lada-2107/2107.fbx                                                               105,213    4/4    0.287
lada-niva-black/Niva.fbx                                                         134,171    4/4    0.383
lada-niva/model.fbx                                                               74,934    4/4    0.407
mitsubishi-lancer-evolution-6-wwwvecarzcom/FINAL_MODEL_R3.fbx                     75,992    4/4    0.307
subaru-impreza-wrx-sti-2004-custom/SIWRX2004 MRT.fbx                              77,020    4/4    0.285
subaru-impreza/Subaru Impreza Free.fbx                                           139,218    4/4    0.329
