'use strict';
// Disabled legacy full replacement. Only additive recovery is permitted.
(function(){
 if(new URLSearchParams(location.search).get('syncv2')!=='restaurar')return;
 alert('La sustitución completa del catálogo está desactivada para proteger tus modificaciones. Utiliza Mis datos para descargar un respaldo.');
})();
