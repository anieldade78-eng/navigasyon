# Navigasyon

Telefonda tarayıcıdan açılan, kurulum gerektirmeyen navigasyon uygulaması. Derleme adımı yoktur; klasörü HTTPS sunan herhangi bir yere koymak yeterlidir (konum izni için HTTPS şarttır).

- `core.js`: mesafe, rota ve veri dönüştürme hesapları
- `app.js`: harita, arama, rota, sürüş ekranı; servis adresleri en üstteki `API` içinde
- `vendor/`: MapLibre GL JS 5.24.1 ve Mapbox vector-tile/pbf

| Veri | Kaynak |
|---|---|
| Harita, sokaklar, mağazalar, istasyonlar, yapımdaki yollar | OpenFreeMap (OpenStreetMap) |
| Adres arama, yer ayrıntıları | Nominatim |
| Rota | OSRM (araba), routing.openstreetmap.de (bisiklet, yürüyüş) |
| Otoyol çalışması, kapanma, uyarı | Autobahn GmbH |
| Trafik lambası konumları | Overpass |
| Canlı trafik, gecikme, şehir içi olaylar | TomTom (isteğe bağlı anahtar, Ayarlar'dan girilir) |

Bu ortak sunucular kişisel kullanım içindir. Çok kullanıcılı yayında kendi sunucun veya ücretli bir servis gerekir.
