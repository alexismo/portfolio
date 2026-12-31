export const MONTREAL_LENGTH = 1550;
export const UMEA_LENGTH = 1450;
export const SHANGHAI_LENGTH = 1550;

export const MONTREAL_PROCEDURAL_CONFIG = {
  id: "montreal",
  trackLength: MONTREAL_LENGTH,
  chunkLength: 30,
  word: "INTERACTION",
  acts: [
    { startDist: 0, endDist: 450 },
    { startDist: 450, endDist: 1050 },
    { startDist: 1050, endDist: MONTREAL_LENGTH, allowDoubleSqueeze: true },
  ],
  kickerMesh: "Mtl_RoadworkKicker",
  busMesh: "Mtl_StmBus",
  lowMeshes: ["Mtl_OrangeCone", "Mtl_Sawhorse"],
  highMeshes: ["Mtl_Scaffolding"],
  fullMeshes: ["Mtl_StmBus"],
  traffic: {
    vehicles: [
      {
        meshName: "Mtl_TrafficCar",
        halfZ: 1.75,
        halfX: 0.78,
        maxY: 1.55,
        speedRange: [5.4, 7.8],
        recedingRange: [4.2, 5.8],
        colors: [0x2e6bb0, 0xf4f4f6, 0x9e322e, 0x264b3c, 0xd4a428],
        allowTaxi: true,
        weight: 5,
      },
      {
        meshName: "Mtl_StmBus",
        halfZ: 3.1,
        halfX: 0.84,
        maxY: 2.38,
        speedRange: [4.8, 6.2],
        recedingRange: [3.6, 4.8],
        weight: 2,
      },
      {
        meshName: "Mtl_MovingCyclist",
        halfZ: 0.78,
        halfX: 0.44,
        maxY: 1.55,
        speedRange: [3.8, 5.2],
        recedingRange: [3.2, 4.4],
        colors: [0xd9382e, 0x2a6fb0, 0x2e8b57],
        weight: 2,
      },
    ],
  },
};

export const UMEA_PROCEDURAL_CONFIG = {
  id: "umea",
  trackLength: UMEA_LENGTH,
  chunkLength: 30,
  word: "DESIGN",
  acts: [
    { startDist: 0, endDist: 450 },
    { startDist: 450, endDist: 1000 },
    { startDist: 1000, endDist: UMEA_LENGTH },
  ],
  kickerMesh: "Umea_TimberKicker",
  busMesh: "Umea_CityBus",
  lowMeshes: ["Umea_GraniteBollard", "Umea_CafePlanter"],
  highMeshes: ["Umea_LightCableArch"],
  fullMeshes: ["Umea_DeliveryVan", "Umea_CityBus"],
  traffic: {
    vehicles: [
      {
        meshName: "Umea_TrafficCar",
        halfZ: 1.75,
        halfX: 0.78,
        maxY: 1.55,
        speedRange: [5.2, 7.4],
        recedingRange: [4.0, 5.5],
        colors: [0xdbe3ec, 0x2f537a, 0x8f3430, 0x3b4858],
        allowTaxi: true,
        weight: 4,
      },
      {
        meshName: "Umea_DeliveryVan",
        halfZ: 2.1,
        halfX: 0.82,
        maxY: 2.15,
        speedRange: [4.8, 6.2],
        recedingRange: [3.8, 4.8],
        weight: 2,
      },
      {
        meshName: "Umea_CityBus",
        halfZ: 3.1,
        halfX: 0.84,
        maxY: 2.38,
        speedRange: [4.6, 5.8],
        recedingRange: [3.6, 4.6],
        weight: 2,
      },
      {
        meshName: "Umea_MovingCyclist",
        halfZ: 0.78,
        halfX: 0.44,
        maxY: 1.55,
        speedRange: [3.8, 5.0],
        recedingRange: [3.2, 4.2],
        colors: [0x2a6fb0, 0xd4a428, 0x3b7a57],
        weight: 2,
      },
    ],
  },
};

export const SHANGHAI_PROCEDURAL_CONFIG = {
  id: "shanghai",
  trackLength: SHANGHAI_LENGTH,
  chunkLength: 30,
  word: "TOKEN",
  acts: [
    { startDist: 0, endDist: 420, fullMeshes: ["Sh_CityBus"] },
    { startDist: 420, endDist: 960, fullMeshes: ["Sh_CityBus"] },
    {
      startDist: 960,
      endDist: SHANGHAI_LENGTH,
      allowDoubleSqueeze: true,
      allowFoodCart: true,
      fullMeshes: ["Sh_CityBus", "Sh_StreetFoodCart"],
    },
  ],
  kickerMesh: "Sh_PlazaKicker",
  busMesh: "Sh_CityBus",
  lowMeshes: ["Sh_EScooter"],
  highMeshes: ["Sh_NeonGantry"],
  fullMeshes: ["Sh_CityBus"],
  traffic: {
    vehicles: [
      {
        meshName: "Sh_TrafficCar",
        halfZ: 1.75,
        halfX: 0.78,
        maxY: 1.55,
        speedRange: [5.8, 8.2],
        recedingRange: [4.4, 6.0],
        colors: [0x20d6c7, 0xe8e8f0, 0x2e6bb0, 0xd9382e, 0xf0f4f8],
        allowTaxi: true,
        weight: 5,
      },
      {
        meshName: "Sh_CityBus",
        halfZ: 3.1,
        halfX: 0.84,
        maxY: 2.38,
        speedRange: [5.0, 6.4],
        recedingRange: [3.8, 5.0],
        weight: 2,
      },
      {
        meshName: "Sh_MovingScooter",
        halfZ: 0.78,
        halfX: 0.44,
        maxY: 1.55,
        speedRange: [4.6, 6.4],
        recedingRange: [3.8, 5.2],
        colors: [0xffc400, 0x00a8ff],
        weight: 3,
      },
    ],
  },
};

export const PROCEDURAL_CONFIG_BY_ID = {
  montreal: MONTREAL_PROCEDURAL_CONFIG,
  umea: UMEA_PROCEDURAL_CONFIG,
  shanghai: SHANGHAI_PROCEDURAL_CONFIG,
};
