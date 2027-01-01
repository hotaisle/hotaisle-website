import json
from vllm.entrypoints.generate.base.protocol import ExtractedToolCallInformation, FunctionCall, ToolCall
from vllm.tool_parsers.abstract_tool_parser import ToolParser, ToolParserManager


class NemotronJSON(ToolParser):
    # The Nano v2 chat template emits a JSON list, not Hermes function tags.
    def extract_tool_calls(self, model_output, request):
        content, start, body = model_output.partition('<TOOLCALL>')
        raw, end, suffix = body.partition('</TOOLCALL>')
        if start and end:
            try:
                calls = json.loads(raw)
                if isinstance(calls, list) and calls:
                    parsed = []
                    for call in calls:
                        name = call['name']
                        args = call['arguments']
                        if isinstance(args, str):
                            args = json.loads(args)
                        if not isinstance(args, dict) or not isinstance(name, str) or not name:
                            raise ValueError('Invalid function call')
                        function = FunctionCall(name=name, arguments=json.dumps(args, allow_nan=False))
                        parsed.append(ToolCall(type='function', function=function))
                    return ExtractedToolCallInformation(tools_called=True, tool_calls=parsed, content=(content + suffix).strip() or None)
            except (KeyError, TypeError, ValueError, RecursionError):
                pass
        return ExtractedToolCallInformation(tools_called=False, tool_calls=[], content=model_output)

    def extract_tool_calls_streaming(self, *args, **kwargs):
        raise NotImplementedError('Use stream=false for Nemotron Nano v2 tool calls')


ToolParserManager.register_module('nemotron_json', module=NemotronJSON)
