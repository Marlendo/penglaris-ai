// Katalog metadata studio (read-only) diturunkan persis dari artefak generated:
// - tools/codegen/generate-studio-descriptor-registry.mjs:551-565
// - libraries/nestjs-libraries/src/ai/defaults/studio-descriptor-fields.generated.ts:21
//   (STUDIO_DESCRIPTOR_REGISTRY — tabs & field name/type per studio)
// - libraries/providers/<id>/src/v1/metadata.ts (id, displayName, mediaCategories)
// Tidak mengandung kredensial, model dynamic, atau endpoint eksekusi/generasi.
// JANGAN edit manual; refresh dari output generator bila descriptor berubah.

export interface StudioFieldDescriptor {
  name: string;
  type: string;
}

export interface StudioTabDescriptor {
  key: string;
  operation: "video" | "image" | "audio";
  model?: string;
  fields: StudioFieldDescriptor[];
}

export interface StudioDescriptorEntry {
  provider: string;
  displayName: string;
  mediaCategories: string[];
  tabs: StudioTabDescriptor[];
}

export const STUDIO_DESCRIPTOR_CATALOG: readonly StudioDescriptorEntry[] = [
  {
    "provider": "azure",
    "displayName": "azure",
    "mediaCategories": [
      "image-focal-point",
      "image-slide",
      "text-to-image"
    ],
    "tabs": [
      {
        "key": "text-to-image",
        "operation": "image",
        "fields": [
          {
            "name": "model",
            "type": "select"
          },
          {
            "name": "prompt",
            "type": "prompt"
          },
          {
            "name": "size",
            "type": "select"
          },
          {
            "name": "n",
            "type": "number"
          }
        ]
      }
    ]
  },
  {
    "provider": "bedrock",
    "displayName": "bedrock",
    "mediaCategories": [
      "image-focal-point",
      "image-slide",
      "text-to-image"
    ],
    "tabs": [
      {
        "key": "text-to-image",
        "operation": "image",
        "fields": [
          {
            "name": "model",
            "type": "select"
          },
          {
            "name": "prompt",
            "type": "prompt"
          },
          {
            "name": "size",
            "type": "select"
          },
          {
            "name": "n",
            "type": "number"
          }
        ]
      }
    ]
  },
  {
    "provider": "black-forest-labs",
    "displayName": "black-forest-labs",
    "mediaCategories": [
      "image-slide",
      "text-to-image"
    ],
    "tabs": [
      {
        "key": "text-to-image",
        "operation": "image",
        "fields": [
          {
            "name": "prompt",
            "type": "prompt"
          },
          {
            "name": "model",
            "type": "select"
          },
          {
            "name": "width",
            "type": "number"
          },
          {
            "name": "height",
            "type": "number"
          },
          {
            "name": "aspect_ratio",
            "type": "select"
          },
          {
            "name": "output_format",
            "type": "select"
          },
          {
            "name": "prompt_upsampling",
            "type": "toggle"
          },
          {
            "name": "safety_tolerance",
            "type": "number"
          },
          {
            "name": "seed",
            "type": "number"
          }
        ]
      }
    ]
  },
  {
    "provider": "deepinfra",
    "displayName": "deepinfra",
    "mediaCategories": [
      "image-slide",
      "image-to-image",
      "image-to-video",
      "text-to-image",
      "text-to-music",
      "text-to-speech",
      "text-to-video"
    ],
    "tabs": [
      {
        "key": "text-to-image",
        "operation": "image",
        "fields": [
          {
            "name": "model",
            "type": "select"
          },
          {
            "name": "prompt",
            "type": "prompt"
          },
          {
            "name": "width",
            "type": "number"
          },
          {
            "name": "height",
            "type": "number"
          },
          {
            "name": "num_inference_steps",
            "type": "number"
          },
          {
            "name": "seed",
            "type": "number"
          }
        ]
      },
      {
        "key": "text-to-video",
        "operation": "video",
        "fields": [
          {
            "name": "model",
            "type": "select"
          },
          {
            "name": "prompt",
            "type": "prompt"
          }
        ]
      },
      {
        "key": "text-to-speech",
        "operation": "audio",
        "fields": [
          {
            "name": "model",
            "type": "select"
          },
          {
            "name": "prompt",
            "type": "prompt"
          },
          {
            "name": "preset_voice",
            "type": "text"
          }
        ]
      }
    ]
  },
  {
    "provider": "did",
    "displayName": "did",
    "mediaCategories": [
      "image-to-video",
      "text-to-video",
      "video-avatar"
    ],
    "tabs": [
      {
        "key": "talking-avatar",
        "operation": "video",
        "fields": [
          {
            "name": "source_image",
            "type": "media"
          },
          {
            "name": "prompt",
            "type": "prompt"
          },
          {
            "name": "voice_provider",
            "type": "select"
          },
          {
            "name": "voice_id",
            "type": "text"
          },
          {
            "name": "stitch",
            "type": "toggle"
          }
        ]
      }
    ]
  },
  {
    "provider": "elevenlabs",
    "displayName": "elevenlabs",
    "mediaCategories": [
      "image-to-video",
      "text-to-image",
      "text-to-speech",
      "text-to-video"
    ],
    "tabs": [
      {
        "key": "text-to-speech",
        "operation": "audio",
        "fields": [
          {
            "name": "prompt",
            "type": "prompt"
          },
          {
            "name": "model",
            "type": "select"
          },
          {
            "name": "voice_id",
            "type": "select"
          },
          {
            "name": "stability",
            "type": "number"
          },
          {
            "name": "similarity_boost",
            "type": "number"
          },
          {
            "name": "style",
            "type": "number"
          },
          {
            "name": "use_speaker_boost",
            "type": "toggle"
          }
        ]
      },
      {
        "key": "text-to-image",
        "operation": "image",
        "fields": [
          {
            "name": "model",
            "type": "select"
          },
          {
            "name": "prompt",
            "type": "prompt"
          },
          {
            "name": "aspect_ratio",
            "type": "select"
          },
          {
            "name": "resolution",
            "type": "select"
          }
        ]
      },
      {
        "key": "gpt-image",
        "operation": "image",
        "fields": [
          {
            "name": "model",
            "type": "select"
          },
          {
            "name": "prompt",
            "type": "prompt"
          },
          {
            "name": "aspect_ratio",
            "type": "select"
          },
          {
            "name": "quality",
            "type": "select"
          }
        ]
      },
      {
        "key": "text-to-video",
        "operation": "video",
        "fields": [
          {
            "name": "model",
            "type": "select"
          },
          {
            "name": "prompt",
            "type": "prompt"
          },
          {
            "name": "duration_secs",
            "type": "number"
          },
          {
            "name": "aspect_ratio",
            "type": "select"
          },
          {
            "name": "resolution",
            "type": "select"
          },
          {
            "name": "generate_audio",
            "type": "toggle"
          }
        ]
      },
      {
        "key": "image-to-video",
        "operation": "video",
        "fields": [
          {
            "name": "model",
            "type": "select"
          },
          {
            "name": "prompt",
            "type": "prompt"
          },
          {
            "name": "duration_secs",
            "type": "number"
          },
          {
            "name": "aspect_ratio",
            "type": "select"
          },
          {
            "name": "resolution",
            "type": "select"
          },
          {
            "name": "generate_audio",
            "type": "toggle"
          },
          {
            "name": "start_frame",
            "type": "media"
          },
          {
            "name": "end_frame",
            "type": "media"
          },
          {
            "name": "reference_image_1",
            "type": "media"
          },
          {
            "name": "reference_image_1_role",
            "type": "select"
          },
          {
            "name": "reference_image_2",
            "type": "media"
          },
          {
            "name": "reference_image_2_role",
            "type": "select"
          },
          {
            "name": "reference_image_3",
            "type": "media"
          },
          {
            "name": "reference_image_3_role",
            "type": "select"
          }
        ]
      }
    ]
  },
  {
    "provider": "fal",
    "displayName": "fal.ai",
    "mediaCategories": [
      "image-slide",
      "image-to-video",
      "text-to-image",
      "text-to-music",
      "text-to-video"
    ],
    "tabs": [
      {
        "key": "text-to-image",
        "operation": "image",
        "model": "fal-ai/flux/schnell",
        "fields": [
          {
            "name": "prompt",
            "type": "prompt"
          },
          {
            "name": "image_size",
            "type": "select"
          },
          {
            "name": "num_inference_steps",
            "type": "number"
          },
          {
            "name": "output_format",
            "type": "select"
          },
          {
            "name": "seed",
            "type": "number"
          },
          {
            "name": "enable_safety_checker",
            "type": "toggle"
          }
        ]
      },
      {
        "key": "text-to-video",
        "operation": "video",
        "fields": [
          {
            "name": "model",
            "type": "select"
          },
          {
            "name": "prompt",
            "type": "prompt"
          },
          {
            "name": "negative_prompt",
            "type": "text"
          },
          {
            "name": "duration",
            "type": "select"
          },
          {
            "name": "aspect_ratio",
            "type": "select"
          },
          {
            "name": "cfg_scale",
            "type": "number"
          },
          {
            "name": "generate_audio",
            "type": "toggle"
          }
        ]
      },
      {
        "key": "image-to-video",
        "operation": "video",
        "fields": [
          {
            "name": "model",
            "type": "select"
          },
          {
            "name": "image_url",
            "type": "media"
          },
          {
            "name": "prompt",
            "type": "prompt"
          },
          {
            "name": "negative_prompt",
            "type": "text"
          },
          {
            "name": "duration",
            "type": "select"
          },
          {
            "name": "cfg_scale",
            "type": "number"
          },
          {
            "name": "generate_audio",
            "type": "toggle"
          }
        ]
      },
      {
        "key": "pika-text-to-video",
        "operation": "video",
        "model": "fal-ai/pika/v2.2/text-to-video",
        "fields": [
          {
            "name": "prompt",
            "type": "prompt"
          },
          {
            "name": "negative_prompt",
            "type": "text"
          },
          {
            "name": "aspect_ratio",
            "type": "select"
          },
          {
            "name": "resolution",
            "type": "select"
          },
          {
            "name": "duration",
            "type": "select"
          },
          {
            "name": "seed",
            "type": "number"
          }
        ]
      },
      {
        "key": "pika-image-to-video",
        "operation": "video",
        "model": "fal-ai/pika/v2.2/image-to-video",
        "fields": [
          {
            "name": "image_url",
            "type": "media"
          },
          {
            "name": "prompt",
            "type": "prompt"
          },
          {
            "name": "negative_prompt",
            "type": "text"
          },
          {
            "name": "resolution",
            "type": "select"
          },
          {
            "name": "duration",
            "type": "select"
          },
          {
            "name": "seed",
            "type": "number"
          }
        ]
      },
      {
        "key": "text-to-music",
        "operation": "audio",
        "model": "fal-ai/stable-audio",
        "fields": [
          {
            "name": "prompt",
            "type": "prompt"
          },
          {
            "name": "seconds_total",
            "type": "number"
          },
          {
            "name": "cfg_scale",
            "type": "number"
          },
          {
            "name": "seed",
            "type": "number"
          }
        ]
      }
    ]
  },
  {
    "provider": "fireworks",
    "displayName": "fireworks",
    "mediaCategories": [
      "image-focal-point",
      "image-slide",
      "image-to-image",
      "text-to-image"
    ],
    "tabs": [
      {
        "key": "text-to-image",
        "operation": "image",
        "fields": [
          {
            "name": "model",
            "type": "select"
          },
          {
            "name": "prompt",
            "type": "prompt"
          },
          {
            "name": "aspect_ratio",
            "type": "select"
          },
          {
            "name": "num_inference_steps",
            "type": "number"
          },
          {
            "name": "guidance_scale",
            "type": "number"
          },
          {
            "name": "seed",
            "type": "number"
          }
        ]
      }
    ]
  },
  {
    "provider": "gateway",
    "displayName": "gateway",
    "mediaCategories": [
      "image-to-image",
      "image-to-video",
      "text-to-image",
      "text-to-video"
    ],
    "tabs": [
      {
        "key": "text-to-image",
        "operation": "image",
        "fields": [
          {
            "name": "model",
            "type": "select"
          },
          {
            "name": "prompt",
            "type": "prompt"
          },
          {
            "name": "size",
            "type": "select"
          },
          {
            "name": "n",
            "type": "number"
          }
        ]
      },
      {
        "key": "text-to-video",
        "operation": "video",
        "fields": [
          {
            "name": "model",
            "type": "select"
          },
          {
            "name": "prompt",
            "type": "prompt"
          },
          {
            "name": "seconds",
            "type": "number"
          },
          {
            "name": "aspect_ratio",
            "type": "select"
          }
        ]
      },
      {
        "key": "image-to-video",
        "operation": "video",
        "fields": [
          {
            "name": "model",
            "type": "select"
          },
          {
            "name": "image",
            "type": "media"
          },
          {
            "name": "prompt",
            "type": "prompt"
          },
          {
            "name": "seconds",
            "type": "number"
          }
        ]
      }
    ]
  },
  {
    "provider": "genviral",
    "displayName": "genviral",
    "mediaCategories": [
      "image-to-video",
      "text-to-video"
    ],
    "tabs": [
      {
        "key": "video",
        "operation": "video",
        "fields": [
          {
            "name": "model",
            "type": "select"
          },
          {
            "name": "prompt",
            "type": "prompt"
          },
          {
            "name": "image_url",
            "type": "media"
          },
          {
            "name": "audio_url",
            "type": "media"
          },
          {
            "name": "negative_prompt",
            "type": "text"
          },
          {
            "name": "aspect_ratio",
            "type": "select"
          },
          {
            "name": "duration_seconds",
            "type": "number"
          },
          {
            "name": "fps",
            "type": "number"
          },
          {
            "name": "generate_audio",
            "type": "toggle"
          }
        ]
      }
    ]
  },
  {
    "provider": "google",
    "displayName": "google-ai",
    "mediaCategories": [
      "image-slide",
      "text-to-image",
      "text-to-video"
    ],
    "tabs": [
      {
        "key": "text-to-image",
        "operation": "image",
        "fields": [
          {
            "name": "model",
            "type": "select"
          },
          {
            "name": "prompt",
            "type": "prompt"
          },
          {
            "name": "aspectRatio",
            "type": "select"
          },
          {
            "name": "sampleCount",
            "type": "number"
          }
        ]
      },
      {
        "key": "text-to-video",
        "operation": "video",
        "fields": [
          {
            "name": "model",
            "type": "select"
          },
          {
            "name": "prompt",
            "type": "prompt"
          },
          {
            "name": "negativePrompt",
            "type": "text"
          },
          {
            "name": "aspectRatio",
            "type": "select"
          },
          {
            "name": "resolution",
            "type": "select"
          },
          {
            "name": "durationSeconds",
            "type": "number"
          }
        ]
      }
    ]
  },
  {
    "provider": "groq",
    "displayName": "groq",
    "mediaCategories": [
      "image-focal-point",
      "text-to-speech"
    ],
    "tabs": [
      {
        "key": "text-to-speech",
        "operation": "audio",
        "fields": [
          {
            "name": "model",
            "type": "select"
          },
          {
            "name": "prompt",
            "type": "prompt"
          },
          {
            "name": "voice",
            "type": "text"
          },
          {
            "name": "response_format",
            "type": "select"
          }
        ]
      }
    ]
  },
  {
    "provider": "hedra",
    "displayName": "hedra",
    "mediaCategories": [
      "image-to-video",
      "text-to-video",
      "video-avatar"
    ],
    "tabs": [
      {
        "key": "character-video",
        "operation": "video",
        "fields": [
          {
            "name": "start_keyframe",
            "type": "media"
          },
          {
            "name": "prompt",
            "type": "prompt"
          },
          {
            "name": "aspect_ratio",
            "type": "select"
          }
        ]
      }
    ]
  },
  {
    "provider": "higgsfield",
    "displayName": "higgsfield",
    "mediaCategories": [
      "image-slide",
      "image-to-video",
      "text-to-image"
    ],
    "tabs": [
      {
        "key": "text-to-image",
        "operation": "image",
        "model": "soul",
        "fields": [
          {
            "name": "prompt",
            "type": "prompt"
          },
          {
            "name": "width_and_height",
            "type": "select"
          },
          {
            "name": "quality",
            "type": "select"
          },
          {
            "name": "batch_size",
            "type": "number"
          },
          {
            "name": "image_url",
            "type": "media"
          },
          {
            "name": "enhance_prompt",
            "type": "toggle"
          },
          {
            "name": "seed",
            "type": "number"
          }
        ]
      },
      {
        "key": "image-to-video",
        "operation": "video",
        "fields": [
          {
            "name": "model",
            "type": "select"
          },
          {
            "name": "image_url",
            "type": "media"
          },
          {
            "name": "prompt",
            "type": "prompt"
          },
          {
            "name": "enhance_prompt",
            "type": "toggle"
          },
          {
            "name": "seed",
            "type": "number"
          }
        ]
      },
      {
        "key": "speak",
        "operation": "video",
        "model": "speak",
        "fields": [
          {
            "name": "image_url",
            "type": "media"
          },
          {
            "name": "audio_url",
            "type": "media"
          },
          {
            "name": "prompt",
            "type": "prompt"
          },
          {
            "name": "quality",
            "type": "select"
          },
          {
            "name": "duration",
            "type": "number"
          },
          {
            "name": "seed",
            "type": "number"
          }
        ]
      }
    ]
  },
  {
    "provider": "ideogram",
    "displayName": "ideogram",
    "mediaCategories": [
      "image-slide",
      "image-to-image",
      "text-to-image"
    ],
    "tabs": [
      {
        "key": "text-to-image",
        "operation": "image",
        "fields": [
          {
            "name": "prompt",
            "type": "prompt"
          },
          {
            "name": "aspect_ratio",
            "type": "select"
          },
          {
            "name": "rendering_speed",
            "type": "select"
          },
          {
            "name": "style_type",
            "type": "select"
          },
          {
            "name": "magic_prompt",
            "type": "select"
          },
          {
            "name": "negative_prompt",
            "type": "text"
          },
          {
            "name": "num_images",
            "type": "number"
          }
        ]
      }
    ]
  },
  {
    "provider": "kling",
    "displayName": "Kling AI",
    "mediaCategories": [
      "image-to-video",
      "text-to-image",
      "text-to-video"
    ],
    "tabs": [
      {
        "key": "text-to-video",
        "operation": "video",
        "fields": [
          {
            "name": "model",
            "type": "select"
          },
          {
            "name": "prompt",
            "type": "prompt"
          },
          {
            "name": "duration",
            "type": "select"
          },
          {
            "name": "aspect_ratio",
            "type": "select"
          },
          {
            "name": "resolution",
            "type": "select"
          },
          {
            "name": "audio",
            "type": "select"
          }
        ]
      },
      {
        "key": "image-to-video",
        "operation": "video",
        "fields": [
          {
            "name": "model",
            "type": "select"
          },
          {
            "name": "image",
            "type": "media"
          },
          {
            "name": "image_tail",
            "type": "media"
          },
          {
            "name": "prompt",
            "type": "prompt"
          },
          {
            "name": "duration",
            "type": "select"
          },
          {
            "name": "resolution",
            "type": "select"
          },
          {
            "name": "audio",
            "type": "select"
          }
        ]
      },
      {
        "key": "text-to-image",
        "operation": "image",
        "fields": [
          {
            "name": "model",
            "type": "select"
          },
          {
            "name": "prompt",
            "type": "prompt"
          },
          {
            "name": "negative_prompt",
            "type": "text"
          },
          {
            "name": "aspect_ratio",
            "type": "select"
          },
          {
            "name": "resolution",
            "type": "select"
          },
          {
            "name": "n",
            "type": "number"
          }
        ]
      }
    ]
  },
  {
    "provider": "leonardo",
    "displayName": "leonardo",
    "mediaCategories": [
      "image-slide",
      "text-to-image"
    ],
    "tabs": [
      {
        "key": "text-to-image",
        "operation": "image",
        "fields": [
          {
            "name": "model",
            "type": "select"
          },
          {
            "name": "prompt",
            "type": "prompt"
          },
          {
            "name": "negative_prompt",
            "type": "text"
          },
          {
            "name": "width",
            "type": "number"
          },
          {
            "name": "height",
            "type": "number"
          },
          {
            "name": "num_images",
            "type": "number"
          }
        ]
      }
    ]
  },
  {
    "provider": "ltx",
    "displayName": "ltx",
    "mediaCategories": [
      "image-to-video",
      "text-to-video"
    ],
    "tabs": [
      {
        "key": "text-to-video",
        "operation": "video",
        "fields": [
          {
            "name": "prompt",
            "type": "prompt"
          },
          {
            "name": "model",
            "type": "select"
          },
          {
            "name": "resolution",
            "type": "select"
          },
          {
            "name": "duration",
            "type": "number"
          },
          {
            "name": "fps",
            "type": "number"
          },
          {
            "name": "camera_motion",
            "type": "select"
          },
          {
            "name": "generate_audio",
            "type": "toggle"
          }
        ]
      },
      {
        "key": "image-to-video",
        "operation": "video",
        "fields": [
          {
            "name": "image_uri",
            "type": "media"
          },
          {
            "name": "prompt",
            "type": "prompt"
          },
          {
            "name": "model",
            "type": "select"
          },
          {
            "name": "resolution",
            "type": "select"
          },
          {
            "name": "duration",
            "type": "number"
          },
          {
            "name": "fps",
            "type": "number"
          },
          {
            "name": "camera_motion",
            "type": "select"
          },
          {
            "name": "last_frame_uri",
            "type": "media"
          },
          {
            "name": "generate_audio",
            "type": "toggle"
          }
        ]
      },
      {
        "key": "audio-to-video",
        "operation": "video",
        "fields": [
          {
            "name": "audio_uri",
            "type": "media"
          },
          {
            "name": "image_uri",
            "type": "media"
          },
          {
            "name": "prompt",
            "type": "prompt"
          },
          {
            "name": "model",
            "type": "select"
          },
          {
            "name": "resolution",
            "type": "select"
          },
          {
            "name": "duration",
            "type": "number"
          }
        ]
      }
    ]
  },
  {
    "provider": "luma",
    "displayName": "luma",
    "mediaCategories": [
      "image-to-video",
      "text-to-video"
    ],
    "tabs": [
      {
        "key": "text-to-video",
        "operation": "video",
        "fields": [
          {
            "name": "model",
            "type": "select"
          },
          {
            "name": "prompt",
            "type": "prompt"
          },
          {
            "name": "aspect_ratio",
            "type": "select"
          },
          {
            "name": "resolution",
            "type": "select"
          },
          {
            "name": "duration",
            "type": "select"
          },
          {
            "name": "loop",
            "type": "toggle"
          }
        ]
      },
      {
        "key": "image-to-video",
        "operation": "video",
        "fields": [
          {
            "name": "model",
            "type": "select"
          },
          {
            "name": "start_image_url",
            "type": "media"
          },
          {
            "name": "end_image_url",
            "type": "media"
          },
          {
            "name": "prompt",
            "type": "prompt"
          },
          {
            "name": "aspect_ratio",
            "type": "select"
          },
          {
            "name": "resolution",
            "type": "select"
          },
          {
            "name": "duration",
            "type": "select"
          },
          {
            "name": "loop",
            "type": "toggle"
          }
        ]
      }
    ]
  },
  {
    "provider": "minimax",
    "displayName": "minimax",
    "mediaCategories": [
      "image-slide",
      "image-to-video",
      "text-to-video"
    ],
    "tabs": [
      {
        "key": "text-to-video",
        "operation": "video",
        "fields": [
          {
            "name": "model",
            "type": "select"
          },
          {
            "name": "prompt",
            "type": "prompt"
          },
          {
            "name": "prompt_optimizer",
            "type": "toggle"
          }
        ]
      },
      {
        "key": "image-to-video",
        "operation": "video",
        "fields": [
          {
            "name": "model",
            "type": "select"
          },
          {
            "name": "first_frame_image",
            "type": "media"
          },
          {
            "name": "prompt",
            "type": "prompt"
          },
          {
            "name": "prompt_optimizer",
            "type": "toggle"
          }
        ]
      },
      {
        "key": "subject-reference",
        "operation": "video",
        "model": "S2V-01",
        "fields": [
          {
            "name": "subject_image",
            "type": "media"
          },
          {
            "name": "prompt",
            "type": "prompt"
          },
          {
            "name": "prompt_optimizer",
            "type": "toggle"
          }
        ]
      }
    ]
  },
  {
    "provider": "openai",
    "displayName": "OpenAI",
    "mediaCategories": [
      "image-focal-point",
      "image-slide",
      "text-to-image",
      "text-to-speech",
      "video-caption"
    ],
    "tabs": [
      {
        "key": "gpt-image",
        "operation": "image",
        "model": "gpt-image-1",
        "fields": [
          {
            "name": "prompt",
            "type": "prompt"
          },
          {
            "name": "size",
            "type": "select"
          },
          {
            "name": "quality",
            "type": "select"
          },
          {
            "name": "background",
            "type": "select"
          },
          {
            "name": "output_format",
            "type": "select"
          },
          {
            "name": "n",
            "type": "number"
          }
        ]
      },
      {
        "key": "text-to-speech",
        "operation": "audio",
        "fields": [
          {
            "name": "prompt",
            "type": "prompt"
          },
          {
            "name": "model",
            "type": "select"
          },
          {
            "name": "voice",
            "type": "select"
          },
          {
            "name": "response_format",
            "type": "select"
          },
          {
            "name": "speed",
            "type": "number"
          }
        ]
      }
    ]
  },
  {
    "provider": "openrouter",
    "displayName": "openrouter",
    "mediaCategories": [
      "image-to-image",
      "text-to-image"
    ],
    "tabs": [
      {
        "key": "text-to-image",
        "operation": "image",
        "fields": [
          {
            "name": "model",
            "type": "select"
          },
          {
            "name": "prompt",
            "type": "prompt"
          },
          {
            "name": "n",
            "type": "number"
          },
          {
            "name": "aspect_ratio",
            "type": "select"
          },
          {
            "name": "resolution",
            "type": "select"
          },
          {
            "name": "output_format",
            "type": "select"
          },
          {
            "name": "seed",
            "type": "number"
          }
        ]
      }
    ]
  },
  {
    "provider": "qwen",
    "displayName": "qwen",
    "mediaCategories": [
      "image-slide",
      "image-to-video",
      "text-to-image",
      "text-to-video"
    ],
    "tabs": [
      {
        "key": "text-to-image",
        "operation": "image",
        "fields": [
          {
            "name": "model",
            "type": "select"
          },
          {
            "name": "prompt",
            "type": "prompt"
          },
          {
            "name": "negative_prompt",
            "type": "text"
          },
          {
            "name": "size",
            "type": "select"
          },
          {
            "name": "prompt_extend",
            "type": "toggle"
          },
          {
            "name": "watermark",
            "type": "toggle"
          },
          {
            "name": "seed",
            "type": "number"
          }
        ]
      },
      {
        "key": "text-to-video",
        "operation": "video",
        "fields": [
          {
            "name": "model",
            "type": "select"
          },
          {
            "name": "prompt",
            "type": "prompt"
          },
          {
            "name": "negative_prompt",
            "type": "text"
          },
          {
            "name": "size",
            "type": "select"
          },
          {
            "name": "duration",
            "type": "number"
          },
          {
            "name": "prompt_extend",
            "type": "toggle"
          }
        ]
      },
      {
        "key": "image-to-video",
        "operation": "video",
        "fields": [
          {
            "name": "model",
            "type": "select"
          },
          {
            "name": "img_url",
            "type": "media"
          },
          {
            "name": "prompt",
            "type": "prompt"
          },
          {
            "name": "negative_prompt",
            "type": "text"
          },
          {
            "name": "prompt_extend",
            "type": "toggle"
          }
        ]
      }
    ]
  },
  {
    "provider": "recraft",
    "displayName": "recraft",
    "mediaCategories": [
      "image-slide",
      "text-to-image"
    ],
    "tabs": [
      {
        "key": "text-to-image",
        "operation": "image",
        "fields": [
          {
            "name": "model",
            "type": "select"
          },
          {
            "name": "prompt",
            "type": "prompt"
          },
          {
            "name": "style",
            "type": "select"
          },
          {
            "name": "size",
            "type": "select"
          },
          {
            "name": "n",
            "type": "number"
          }
        ]
      }
    ]
  },
  {
    "provider": "reelfarm",
    "displayName": "reelfarm",
    "mediaCategories": [
      "image-to-video",
      "text-to-video"
    ],
    "tabs": [
      {
        "key": "slideshow",
        "operation": "video",
        "fields": [
          {
            "name": "prompt",
            "type": "prompt"
          },
          {
            "name": "aspect_ratio",
            "type": "select"
          },
          {
            "name": "keep_original_aspect_ratio",
            "type": "toggle"
          },
          {
            "name": "duration",
            "type": "number"
          },
          {
            "name": "image_1",
            "type": "media"
          },
          {
            "name": "image_2",
            "type": "media"
          },
          {
            "name": "image_3",
            "type": "media"
          },
          {
            "name": "image_4",
            "type": "media"
          }
        ]
      }
    ]
  },
  {
    "provider": "runway",
    "displayName": "runway",
    "mediaCategories": [
      "image-slide",
      "image-to-video",
      "text-to-image"
    ],
    "tabs": [
      {
        "key": "image-to-video",
        "operation": "video",
        "fields": [
          {
            "name": "model",
            "type": "select"
          },
          {
            "name": "promptImage",
            "type": "media"
          },
          {
            "name": "prompt",
            "type": "prompt"
          },
          {
            "name": "duration",
            "type": "select"
          },
          {
            "name": "ratio",
            "type": "select"
          },
          {
            "name": "seed",
            "type": "number"
          }
        ]
      },
      {
        "key": "text-to-image",
        "operation": "image",
        "model": "gen4_image",
        "fields": [
          {
            "name": "prompt",
            "type": "prompt"
          },
          {
            "name": "ratio",
            "type": "select"
          }
        ]
      }
    ]
  },
  {
    "provider": "siliconflow",
    "displayName": "siliconflow",
    "mediaCategories": [
      "image-slide",
      "image-to-image",
      "image-to-video",
      "text-to-image",
      "text-to-speech",
      "text-to-video"
    ],
    "tabs": [
      {
        "key": "text-to-image",
        "operation": "image",
        "fields": [
          {
            "name": "model",
            "type": "select"
          },
          {
            "name": "prompt",
            "type": "prompt"
          },
          {
            "name": "negative_prompt",
            "type": "text"
          },
          {
            "name": "image_size",
            "type": "select"
          },
          {
            "name": "num_inference_steps",
            "type": "number"
          },
          {
            "name": "batch_size",
            "type": "number"
          },
          {
            "name": "seed",
            "type": "number"
          }
        ]
      },
      {
        "key": "text-to-video",
        "operation": "video",
        "fields": [
          {
            "name": "model",
            "type": "select"
          },
          {
            "name": "prompt",
            "type": "prompt"
          },
          {
            "name": "negative_prompt",
            "type": "text"
          },
          {
            "name": "image_size",
            "type": "select"
          },
          {
            "name": "seed",
            "type": "number"
          }
        ]
      },
      {
        "key": "image-to-video",
        "operation": "video",
        "fields": [
          {
            "name": "model",
            "type": "select"
          },
          {
            "name": "image",
            "type": "media"
          },
          {
            "name": "prompt",
            "type": "prompt"
          },
          {
            "name": "image_size",
            "type": "select"
          }
        ]
      },
      {
        "key": "text-to-speech",
        "operation": "audio",
        "fields": [
          {
            "name": "model",
            "type": "select"
          },
          {
            "name": "prompt",
            "type": "prompt"
          },
          {
            "name": "voice",
            "type": "text"
          },
          {
            "name": "response_format",
            "type": "select"
          }
        ]
      }
    ]
  },
  {
    "provider": "stability-ai",
    "displayName": "stability",
    "mediaCategories": [
      "image-slide",
      "text-to-image"
    ],
    "tabs": [
      {
        "key": "text-to-image",
        "operation": "image",
        "fields": [
          {
            "name": "prompt",
            "type": "prompt"
          },
          {
            "name": "model",
            "type": "select"
          },
          {
            "name": "aspect_ratio",
            "type": "select"
          },
          {
            "name": "negative_prompt",
            "type": "text"
          },
          {
            "name": "style_preset",
            "type": "select"
          },
          {
            "name": "output_format",
            "type": "select"
          },
          {
            "name": "seed",
            "type": "number"
          }
        ]
      }
    ]
  },
  {
    "provider": "suno",
    "displayName": "suno",
    "mediaCategories": [
      "text-to-music"
    ],
    "tabs": [
      {
        "key": "song",
        "operation": "audio",
        "fields": [
          {
            "name": "prompt",
            "type": "prompt"
          },
          {
            "name": "style",
            "type": "text"
          },
          {
            "name": "title",
            "type": "text"
          },
          {
            "name": "model",
            "type": "select"
          },
          {
            "name": "vocalGender",
            "type": "select"
          },
          {
            "name": "styleWeight",
            "type": "number"
          },
          {
            "name": "instrumental",
            "type": "toggle"
          }
        ]
      },
      {
        "key": "instrumental",
        "operation": "audio",
        "fields": [
          {
            "name": "prompt",
            "type": "prompt"
          },
          {
            "name": "style",
            "type": "text"
          },
          {
            "name": "title",
            "type": "text"
          },
          {
            "name": "model",
            "type": "select"
          },
          {
            "name": "styleWeight",
            "type": "number"
          },
          {
            "name": "instrumental",
            "type": "toggle"
          }
        ]
      }
    ]
  },
  {
    "provider": "tavus",
    "displayName": "tavus",
    "mediaCategories": [
      "image-to-video",
      "text-to-video",
      "video-avatar"
    ],
    "tabs": [
      {
        "key": "replica-video",
        "operation": "video",
        "fields": [
          {
            "name": "replica_id",
            "type": "text"
          },
          {
            "name": "prompt",
            "type": "prompt"
          },
          {
            "name": "video_name",
            "type": "text"
          }
        ]
      }
    ]
  },
  {
    "provider": "togetherai",
    "displayName": "togetherai",
    "mediaCategories": [
      "image-focal-point",
      "image-slide",
      "image-to-image",
      "image-to-video",
      "text-to-image",
      "text-to-speech",
      "text-to-video"
    ],
    "tabs": [
      {
        "key": "text-to-image",
        "operation": "image",
        "fields": [
          {
            "name": "model",
            "type": "select"
          },
          {
            "name": "prompt",
            "type": "prompt"
          },
          {
            "name": "width",
            "type": "number"
          },
          {
            "name": "height",
            "type": "number"
          },
          {
            "name": "steps",
            "type": "number"
          },
          {
            "name": "n",
            "type": "number"
          },
          {
            "name": "seed",
            "type": "number"
          }
        ]
      },
      {
        "key": "text-to-video",
        "operation": "video",
        "fields": [
          {
            "name": "model",
            "type": "select"
          },
          {
            "name": "prompt",
            "type": "prompt"
          },
          {
            "name": "negative_prompt",
            "type": "text"
          },
          {
            "name": "ratio",
            "type": "select"
          },
          {
            "name": "seconds",
            "type": "number"
          },
          {
            "name": "generate_audio",
            "type": "toggle"
          },
          {
            "name": "seed",
            "type": "number"
          }
        ]
      },
      {
        "key": "image-to-video",
        "operation": "video",
        "fields": [
          {
            "name": "model",
            "type": "select"
          },
          {
            "name": "frame_image",
            "type": "media"
          },
          {
            "name": "prompt",
            "type": "prompt"
          },
          {
            "name": "ratio",
            "type": "select"
          },
          {
            "name": "seconds",
            "type": "number"
          }
        ]
      },
      {
        "key": "text-to-speech",
        "operation": "audio",
        "fields": [
          {
            "name": "model",
            "type": "select"
          },
          {
            "name": "prompt",
            "type": "prompt"
          },
          {
            "name": "voice",
            "type": "text"
          },
          {
            "name": "response_format",
            "type": "select"
          }
        ]
      }
    ]
  },
  {
    "provider": "vertex",
    "displayName": "vertex",
    "mediaCategories": [
      "image-focal-point",
      "image-slide",
      "text-to-image",
      "text-to-video"
    ],
    "tabs": [
      {
        "key": "text-to-video",
        "operation": "video",
        "fields": [
          {
            "name": "model",
            "type": "select"
          },
          {
            "name": "prompt",
            "type": "prompt"
          },
          {
            "name": "negativePrompt",
            "type": "text"
          },
          {
            "name": "aspectRatio",
            "type": "select"
          },
          {
            "name": "durationSeconds",
            "type": "number"
          }
        ]
      },
      {
        "key": "text-to-image",
        "operation": "image",
        "fields": [
          {
            "name": "model",
            "type": "select"
          },
          {
            "name": "prompt",
            "type": "prompt"
          },
          {
            "name": "negativePrompt",
            "type": "text"
          },
          {
            "name": "aspectRatio",
            "type": "select"
          },
          {
            "name": "sampleCount",
            "type": "number"
          }
        ]
      }
    ]
  },
  {
    "provider": "wan",
    "displayName": "wan",
    "mediaCategories": [
      "image-slide",
      "image-to-video",
      "text-to-image",
      "text-to-video"
    ],
    "tabs": [
      {
        "key": "text-to-image",
        "operation": "image",
        "fields": [
          {
            "name": "model",
            "type": "select"
          },
          {
            "name": "prompt",
            "type": "prompt"
          },
          {
            "name": "negative_prompt",
            "type": "text"
          },
          {
            "name": "size",
            "type": "select"
          },
          {
            "name": "n",
            "type": "number"
          },
          {
            "name": "prompt_extend",
            "type": "toggle"
          }
        ]
      },
      {
        "key": "text-to-video",
        "operation": "video",
        "fields": [
          {
            "name": "model",
            "type": "select"
          },
          {
            "name": "prompt",
            "type": "prompt"
          },
          {
            "name": "negative_prompt",
            "type": "text"
          },
          {
            "name": "size",
            "type": "select"
          },
          {
            "name": "duration",
            "type": "number"
          },
          {
            "name": "prompt_extend",
            "type": "toggle"
          }
        ]
      },
      {
        "key": "image-to-video",
        "operation": "video",
        "fields": [
          {
            "name": "model",
            "type": "select"
          },
          {
            "name": "img_url",
            "type": "media"
          },
          {
            "name": "prompt",
            "type": "prompt"
          },
          {
            "name": "negative_prompt",
            "type": "text"
          },
          {
            "name": "resolution",
            "type": "select"
          },
          {
            "name": "duration",
            "type": "number"
          }
        ]
      }
    ]
  },
  {
    "provider": "xai",
    "displayName": "xai",
    "mediaCategories": [
      "image-focal-point",
      "image-slide",
      "image-to-image",
      "text-to-image"
    ],
    "tabs": [
      {
        "key": "text-to-image",
        "operation": "image",
        "fields": [
          {
            "name": "model",
            "type": "select"
          },
          {
            "name": "prompt",
            "type": "prompt"
          },
          {
            "name": "n",
            "type": "number"
          }
        ]
      }
    ]
  }
];
