/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file GeofenceMap.jsx
 * @description Interactive Leaflet map for drawing school geofence boundaries
 * @module portal/components/admin/GeofenceMap
 *
 * @requires leaflet - Map rendering library
 * @requires leaflet-draw - Drawing controls for polygons
 * @requires react-leaflet - React wrapper for Leaflet
 */

import React, { useEffect, useRef } from 'react';
import { MapContainer, TileLayer, useMap } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import 'leaflet-draw/dist/leaflet.draw.css';
import 'leaflet-draw';

import markerIcon2x from 'leaflet/dist/images/marker-icon-2x.png';
import markerIcon from 'leaflet/dist/images/marker-icon.png';
import markerShadow from 'leaflet/dist/images/marker-shadow.png';

// Fix Leaflet default marker icon paths
delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: markerIcon2x,
  iconUrl: markerIcon,
  shadowUrl: markerShadow,
});

// Custom styles for draw controls
const style = document.createElement('style');
style.textContent = `
  .leaflet-draw-toolbar {
    background: white !important;
    border-radius: 8px !important;
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.2) !important;
    padding: 6px !important;
  }

  .leaflet-draw-draw-polygon {
    border-radius: 4px !important;
    width: 34px !important;
    height: 34px !important;
    position: relative !important;
    box-shadow: 0 0 0 3px rgba(24, 144, 255, 0.3) !important;
    animation: highlight 2s ease-in-out infinite !important;
  }

  @keyframes highlight {
    0%, 100% {
      box-shadow: 0 0 0 3px rgba(24, 144, 255, 0.3) !important;
    }
    50% {
      box-shadow: 0 0 0 6px rgba(24, 144, 255, 0.5) !important;
    }
  }

  .leaflet-draw-draw-polygon:hover {
    transform: scale(1.1);
    transition: transform 0.2s;
  }

  .leaflet-draw-edit-edit,
  .leaflet-draw-edit-remove {
    width: 32px !important;
    height: 32px !important;
    border-radius: 4px !important;
  }

  .leaflet-draw-edit-edit:hover,
  .leaflet-draw-edit-remove:hover {
    transform: scale(1.05);
    transition: all 0.2s;
  }
`;
document.head.appendChild(style);

/**
 * Internal component to handle map center changes and resize
 */
const MapController = ({ center }) => {
  const map = useMap();

  useEffect(() => {
    if (center) {
      map.setView(center, map.getZoom());
    }
  }, [center, map]);

  // Force map to recalculate size when container changes
  useEffect(() => {
    const resizeObserver = new ResizeObserver(() => {
      map.invalidateSize();
    });

    const container = map.getContainer();
    if (container) {
      resizeObserver.observe(container);
    }

    // Initial invalidate to ensure proper sizing
    setTimeout(() => map.invalidateSize(), 100);

    return () => {
      resizeObserver.disconnect();
    };
  }, [map]);

  return null;
};

/**
 * Internal component to handle Leaflet.Draw controls
 */
const DrawControl = ({ onGeofenceChange, initialShape }) => {
  const map = useMap();
  const featureGroupRef = useRef(new L.FeatureGroup());

  useEffect(() => {
    map.addLayer(featureGroupRef.current);

    const drawControl = new L.Control.Draw({
      position: 'topright',
      draw: {
        polygon: {
          allowIntersection: false,
          shapeOptions: { color: '#1890ff' },
        },
        rectangle: false,
        circle: false,
        circlemarker: false,
        marker: false,
        polyline: false,
      },
      edit: {
        featureGroup: featureGroupRef.current,
      },
    });

    map.addControl(drawControl);

    /**
     * Get all drawn layers as GeoJSON
     */
    const getAllLayersAsGeoJSON = () => {
      const layers = [];
      featureGroupRef.current.eachLayer((layer) => {
        layers.push(layer.toGeoJSON());
      });

      if (layers.length === 0) {
        return null;
      } else if (layers.length === 1) {
        return layers[0];
      } else {
        return {
          type: 'FeatureCollection',
          features: layers,
        };
      }
    };

    const onDrawCreated = (e) => {
      const { layer } = e;
      featureGroupRef.current.addLayer(layer);
      onGeofenceChange(getAllLayersAsGeoJSON());
    };

    const onDrawEdited = () => {
      onGeofenceChange(getAllLayersAsGeoJSON());
    };

    const onDrawDeleted = () => {
      onGeofenceChange(getAllLayersAsGeoJSON());
    };

    map.on(L.Draw.Event.CREATED, onDrawCreated);
    map.on(L.Draw.Event.EDITED, onDrawEdited);
    map.on(L.Draw.Event.DELETED, onDrawDeleted);

    // Load initial shape if provided
    if (initialShape) {
      const layer = L.geoJSON(initialShape);
      layer.eachLayer((l) => featureGroupRef.current.addLayer(l));
    }

    return () => {
      map.removeControl(drawControl);
      map.removeLayer(featureGroupRef.current);
      map.off(L.Draw.Event.CREATED, onDrawCreated);
      map.off(L.Draw.Event.EDITED, onDrawEdited);
      map.off(L.Draw.Event.DELETED, onDrawDeleted);
    };
  }, [map, onGeofenceChange, initialShape]);

  return null;
};

/**
 * Interactive map component for defining school geofence boundaries
 * Uses Leaflet with OpenStreetMap tiles and polygon drawing tools
 *
 * @component
 * @param {Object} props
 * @param {Object} [props.initialShape] - GeoJSON shape to display on load
 * @param {Function} props.onGeofenceChange - Callback with GeoJSON when shape changes
 * @param {Array<number>} props.center - Map center coordinates [lat, lng]
 * @returns {JSX.Element} Interactive map with drawing controls
 */
const GeofenceMap = ({ initialShape, onGeofenceChange, center }) => {
  return (
    <MapContainer
      center={center}
      zoom={13}
      style={{ height: '100%', width: '100%', minHeight: '400px' }}
    >
      <TileLayer
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
      />
      <DrawControl onGeofenceChange={onGeofenceChange} initialShape={initialShape} />
      <MapController center={center} />
    </MapContainer>
  );
};

export default GeofenceMap;
